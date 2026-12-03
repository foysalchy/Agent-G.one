import { companyPrompt } from "./company";
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs/promises";
import path from "node:path";
import type { Agent } from "@prisma/client";
import { db } from "./db";
import { recordUsage } from "./collab";
import { llmCreate } from "./llm";
import { imageBlocks, isImage, parseAttachments, readAssetRaw } from "./assets";
import { browserCheck, screenshotUrl } from "./qa";

const g = globalThis as unknown as { liveBusy?: Set<string> };
const busy = (g.liveBusy ??= new Set<string>());
export const isBusy = (meetingId: string) => busy.has(meetingId);

const MAX_PARTICIPANTS = 8;
const WORKSPACE = path.join(process.cwd(), "workspace");

const text = (res: { content: { type: string }[] }) =>
  (res.content as Anthropic.ContentBlock[]).filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim();

const PRESENT_TOOLS: Anthropic.Tool[] = [
  {
    name: "present_file",
    description: "Share your screen: show a file from the project folder to everyone in the meeting (text files are shown as text, images as pictures). Use it when someone asks to see something or you want to back a point with the actual file.",
    input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
  {
    name: "present_page",
    description: "Share your screen: show a web page as a real screenshot. Give EITHER a public url (https://…) OR a page of our own project (e.g. index.html).",
    input_schema: { type: "object", properties: { url: { type: "string" }, page: { type: "string" } } },
  },
];

async function participantsOf(meetingId: string) {
  const m = await db.meeting.findUniqueOrThrow({ where: { id: meetingId } });
  const ids: string[] = JSON.parse(m.participants || "[]");
  const agents = await db.agent.findMany({ where: { projectId: m.projectId } });
  return { meeting: m, agents, people: ids.map((i) => agents.find((a) => a.id === i)).filter((a): a is Agent => !!a).slice(0, MAX_PARTICIPANTS) };
}

const label = (a: Agent) => `${a.persona || a.name} (${a.role})`;

async function transcriptFor(meetingId: string, agents: Agent[]) {
  const msgs = await db.message.findMany({ where: { meetingId }, orderBy: { createdAt: "desc" }, take: 40 });
  msgs.reverse();
  const lines = msgs.map((m) => {
    const who = m.agentId ? label(agents.find((a) => a.id === m.agentId) ?? ({ name: m.authorName, role: "", persona: m.authorName } as Agent)) : m.authorType === "CHAIRMAN" ? `${m.authorName} (human Chairman)` : m.authorName;
    const att = parseAttachments(m.attachments);
    return `${who}: ${m.content}${att.length ? ` [shared: ${att.join(", ")}]` : ""}`;
  });
  const images = msgs.flatMap((m) => parseAttachments(m.attachments)).filter(isImage);
  return { transcript: lines.join("\n\n"), images };
}

/** One agent takes a turn. Returns false if they passed. They may share their screen (present_*) while talking. */
async function turn(projectId: string, meetingId: string, topic: string, agent: Agent, agents: Agent[], instruction: string) {
  const { transcript, images } = await transcriptFor(meetingId, agents);
  const blocks = await imageBlocks(projectId, images);
  const company = await companyPrompt(projectId);
  const system =
    `You are ${agent.persona || agent.name}, the ${agent.name} (${agent.role}), in a LIVE meeting with colleagues and the human Chairman. Topic: ${topic}.\n${agent.systemPrompt}\n${company}` +
    "Talk like a real colleague: natural, direct, under ~100 words, no headings. Address people by name. Build on what was said; disagree politely when you have a reason. " +
    "If someone shared an image or screen, you can see it: comment on what is actually in it. To show something yourself (a file, our site, a reference page) use present_file or present_page. " +
    "If you have nothing useful to add right now, reply with exactly: PASS";
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: [...blocks, { type: "text", text: `Transcript so far:\n${transcript || "(empty)"}\n\n${instruction}` }] },
  ];
  let said = "";
  for (let i = 0; i < 3; i++) {
    const res = await llmCreate(projectId, agent, { maxTokens: 600, system, tools: PRESENT_TOOLS, messages });
    await recordUsage(`m_${meetingId}`, agent.id, res.usage, res.cost).catch(() => {});
    said = text(res) || said;
    const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !uses.length) break;
    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const u of uses) {
      let out = "Shared on screen.";
      try {
        out = await present(projectId, meetingId, agent, u.name, u.input as Record<string, string>);
      } catch (e) {
        out = `Could not share: ${e instanceof Error ? e.message : String(e)}`;
      }
      results.push({ type: "tool_result", tool_use_id: u.id, content: out });
    }
    messages.push({ role: "user", content: results });
  }
  const clean = said.trim();
  if (!clean || /^PASS\.?$/i.test(clean)) return false;
  await db.message.create({ data: { projectId, meetingId, authorType: "AGENT", authorName: agent.persona || agent.name, agentId: agent.id, content: clean } });
  return true;
}

/** The agent's "screen share": posts the file/page into the meeting for everybody to see. */
async function present(projectId: string, meetingId: string, agent: Agent, tool: string, input: Record<string, string>) {
  const post = (content: string, attachments: string[] = []) =>
    db.message.create({ data: { projectId, meetingId, authorType: "AGENT", authorName: agent.persona || agent.name, agentId: agent.id, content, attachments: attachments.length ? JSON.stringify(attachments) : "" } });
  const base = path.join(WORKSPACE, projectId);
  if (tool === "present_file") {
    const rel = String(input.path ?? "").replace(/\\/g, "/");
    if (rel.split("/").some((s) => s.startsWith(".")) || rel.includes("..")) throw new Error("That path is not shareable");
    if (isImage(rel)) {
      await readAssetRaw(projectId, rel);
      await post(`🖥 shared their screen: ${rel}`, [rel]);
      return "Shared. Everyone can see the image.";
    }
    const body = (await fs.readFile(path.join(base, rel), "utf8")).slice(0, 3500);
    await post(`🖥 shared their screen: ${rel}\n\n${body}`);
    return `Shared. Everyone can read it. Contents (first part):
${body.slice(0, 1500)}`;
  }
  if (tool === "present_page") {
    const shots = path.join(base, ".qa");
    if (input.url) {
      const r = await screenshotUrl(input.url, shots);
      await post(`🖥 shared their screen: ${r.title || r.url}\n${r.url}`, [`.qa/${r.name}`]);
      return `Shared a screenshot of ${r.url}`;
    }
    const r = await browserCheck(base, shots, String(input.page || "index.html"), []);
    await post(`🖥 shared their screen: our page ${r.page}`, [`.qa/${r.shot}`]);
    return `Shared a screenshot of ${r.page}`;
  }
  throw new Error("unknown tool");
}

/** Runs `fn` in the background so the HTTP request returns at once; the room polls for new messages. One job per meeting at a time. */
function background(meetingId: string, fn: () => Promise<void>) {
  if (busy.has(meetingId)) return false;
  busy.add(meetingId);
  void fn()
    .catch(async (e) => {
      const m = await db.meeting.findUnique({ where: { id: meetingId } });
      if (m) await db.message.create({ data: { projectId: m.projectId, meetingId, authorType: "SYSTEM", authorName: "Meeting", content: `Something went wrong: ${e instanceof Error ? e.message : String(e)}` } });
    })
    .finally(() => busy.delete(meetingId));
  return true;
}

/** After the Chairman speaks: tagged participants answer (or everyone, when nobody is tagged). */
export function replyToChairman(meetingId: string, said: string) {
  return background(meetingId, async () => {
    const { meeting, agents, people } = await participantsOf(meetingId);
    const low = said.toLowerCase();
    const tagged = people.filter((p) => low.includes(`@${(p.persona || p.name).toLowerCase()}`) || low.includes(`@${p.name.toLowerCase()}`));
    const everyone = /@(all|team|everyone)\b/.test(low);
    const who = everyone || !tagged.length ? people : tagged;
    for (const p of who) await turn(meeting.projectId, meetingId, meeting.topic, p, agents, "The Chairman just spoke. Reply to them now (or PASS if it is not for you).");
  });
}

/** Agents talk among themselves for a few rounds. */
export function discuss(meetingId: string, rounds: number) {
  return background(meetingId, async () => {
    const { meeting, agents, people } = await participantsOf(meetingId);
    for (let r = 1; r <= Math.min(Math.max(rounds, 1), 3); r++) {
      for (const p of people) {
        if ((await db.meeting.findUnique({ where: { id: meetingId } }))?.status !== "OPEN") return;
        await turn(meeting.projectId, meetingId, meeting.topic, p, agents, `Round ${r}: continue the discussion with your colleagues (talk to each other, not only to the Chairman). Move toward a decision.`);
      }
    }
  });
}

/** Ends the meeting: the first participant writes the decision and action items. */
export async function conclude(meetingId: string) {
  const { meeting, agents, people } = await participantsOf(meetingId);
  const lead = people[0];
  let decision = "Meeting ended.";
  if (lead) {
    const { transcript } = await transcriptFor(meetingId, agents);
    const res = await llmCreate(meeting.projectId, lead, {
      maxTokens: 700,
      system: `You are ${lead.persona || lead.name}, ${lead.role}. You are closing a meeting. Write the minutes: "Decision:" (1-3 sentences), then "Action items:" as a short list of "Name - task". Only use what was actually said.`,
      messages: [{ role: "user", content: `Topic: ${meeting.topic}\n\nTranscript:\n${transcript}` }],
    });
    await recordUsage(`m_${meetingId}`, lead.id, res.usage, res.cost).catch(() => {});
    decision = text(res) || decision;
    await db.message.create({ data: { projectId: meeting.projectId, meetingId, authorType: "AGENT", authorName: lead.persona || lead.name, agentId: lead.id, content: decision } });
  }
  await db.meeting.update({ where: { id: meetingId }, data: { status: "DECIDED", decision, finishedAt: new Date() } });
  return decision;
}
