import { companyPrompt } from "./company";
import Anthropic from "@anthropic-ai/sdk";
import { db } from "./db";
import { llmCreate } from "./llm";
import { imageBlocks, isImage, parseAttachments } from "./assets";

const HISTORY = 40;

/** Planning chat: the CEO (and CTO, when the team has one) answer the Chairman's latest message. */
export async function replyInChat(projectId: string) {
  const agents = await db.agent.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } });
  const ceo = agents.find((a) => !a.parentId);
  if (!ceo) throw new Error("Project has no CEO");
  const cto = agents.find((a) => a.id !== ceo.id && /\bcto\b|chief technology/i.test(`${a.name} ${a.role}`));
  // Who answers: @all/@team → everyone; @Name → those agents; otherwise the leaders (CEO + CTO).
  const lastMsg = await db.message.findFirst({ where: { projectId, meetingId: null, authorType: "CHAIRMAN" }, orderBy: { createdAt: "desc" } });
  const body = (lastMsg?.content ?? "").toLowerCase();
  const everyone = /@(all|team|everyone)\b/.test(body);
  const mentioned = agents.filter((a) => body.includes(`@${a.name.toLowerCase()}`));
  const responders = (everyone ? agents : mentioned.length ? mentioned : [ceo, cto]).filter((a): a is NonNullable<typeof a> => !!a).slice(0, 10);
  const team = agents.map((a) => `${a.name} (${a.role})`).join(", ");

  for (const r of responders) {
    const recent = await db.message.findMany({
      where: { projectId, meetingId: null },
      orderBy: { createdAt: "desc" },
      take: HISTORY,
    });
    const transcript = recent
      .reverse()
      .map((m) => { const a = parseAttachments(m.attachments); return `${m.authorType === "CHAIRMAN" ? `${m.authorName} (human Chairman)` : m.authorName}: ${m.content}${a.length ? ` [attached: ${a.join(", ")}]` : ""}`; })
      .join("\n\n");
    const peers = responders.filter((x) => x.id !== r.id).map((x) => x.name);
    const imgs = await imageBlocks(projectId, recent.flatMap((m) => parseAttachments(m.attachments)).filter(isImage));
    const company = await companyPrompt(projectId);
    const res = await llmCreate(projectId, r, {
      maxTokens: 1200,
      system:
        `You are ${r.name}, ${r.role}, in the project team group chat with the human Chairman${peers.length ? ` and ${peers.join(", ")}` : ""}.\n${r.systemPrompt}\n${company}` +
        "Answer from your own role's perspective and don't repeat what teammates already said.\n" +
        `Your team: ${team}.\n` +
        "Clarify requirements, raise risks, and propose a plan. When the Chairman shares an SRS or requirements, confirm your understanding and outline how the work will be split across the team. " +
        "Keep replies under ~150 words unless summarising an SRS. Do not claim work is done; execution starts only when the Chairman presses Start build.",
      messages: [{ role: "user", content: [...imgs, { type: "text", text: `Chat so far:\n${transcript}\n\nReply now as ${r.persona || r.name}.` }] }],
    });
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    await db.message.create({
      data: { projectId, authorType: "AGENT", authorName: r.name, agentId: r.id, content: text || "(no reply)" },
    });
  }
}

/** Turns the planning chat into the brief handed to the CEO when a build starts. */
export async function chatBrief(projectId: string) {
  const msgs = await db.message.findMany({ where: { projectId, meetingId: null }, orderBy: { createdAt: "asc" } });
  if (!msgs.some((m) => m.authorType === "CHAIRMAN")) return null;
  const text = msgs.map((m) => `${m.authorName}${m.authorType === "CHAIRMAN" ? " (Chairman)" : ""}: ${m.content}`).join("\n\n");
  return (
    "The Chairman discussed this project with leadership in the team chat below. Treat the Chairman's messages, especially any SRS, as the binding requirements. " +
    "Break the work down, delegate to your team, and deliver everything as files.\n\n=== TEAM CHAT ===\n" +
    text.slice(-30_000)
  );
}
