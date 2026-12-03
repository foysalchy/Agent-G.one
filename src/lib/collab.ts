import { companyPrompt } from "./company";
import type Anthropic from "@anthropic-ai/sdk";
import { llmCreate } from "./llm";
import type { Agent } from "@prisma/client";
import { db } from "./db";

const MAX_MEETINGS_PER_RUN = 4;
const MAX_PARTICIPANTS = 5;
const MEETING_ROUNDS = 2;
const APPROVAL_TIMEOUT_MS = 2 * 60 * 60 * 1000;

export interface CollabCtx {
  runId: string;
  projectId: string;
  agents: Agent[];
  cancelled: boolean;
  tokenLimit: number; // 0 = no limit
  tokens: number;
  meetings: number;
}

export async function emit(runId: string, agentId: string | null, type: string, content: string) {
  await db.event.create({ data: { runId, agentId, type, content: content.slice(0, 80_000) } });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function recordUsage(runId: string, agentId: string, usage: { input_tokens: number; output_tokens: number }, cost = 0) {
  await db.agentUsage.upsert({
    where: { runId_agentId: { runId, agentId } },
    create: { runId, agentId, tokensIn: usage.input_tokens, tokensOut: usage.output_tokens, cost },
    update: { tokensIn: { increment: usage.input_tokens }, tokensOut: { increment: usage.output_tokens }, cost: { increment: cost } },
  });
}

async function addTokens(ctx: CollabCtx, usage: { input_tokens: number; output_tokens: number }, agentId?: string, cost = 0) {
  if (agentId) await recordUsage(ctx.runId, agentId, usage, cost);
  ctx.tokens += usage.input_tokens + usage.output_tokens;
  await db.run.update({
    where: { id: ctx.runId },
    data: { tokensIn: { increment: usage.input_tokens }, tokensOut: { increment: usage.output_tokens }, costUsd: { increment: cost } },
  });
}

/**
 * Critical-action gate. In auto mode the action is approved immediately and logged to the timeline;
 * otherwise it waits (polling the DB) until the chairman decides. If the chairman switches the
 * project to auto mode while waiting, the pending request is auto-approved.
 */
export async function gate(ctx: CollabCtx, agent: Agent, action: string, details: string, opts: { human?: boolean } = {}) {
  const project = await db.project.findUnique({ where: { id: ctx.projectId }, select: { autoMode: true } });
  // human: money-spending actions that auto mode may NOT approve on its own
  const auto = !!project?.autoMode && !opts.human;
  const ap = await db.approval.create({
    data: {
      projectId: ctx.projectId,
      runId: ctx.runId,
      agentName: agent.name,
      action,
      details: details.slice(0, 2000),
      status: auto ? "AUTO_APPROVED" : "PENDING",
      decidedBy: auto ? "auto-mode" : null,
      decidedAt: auto ? new Date() : null,
    },
  });
  if (auto) {
    await emit(ctx.runId, agent.id, "CRITICAL", `Auto-approved (no chairman permission asked): ${action} — ${details}`);
    return { ok: true, note: "approved automatically" };
  }

  await emit(ctx.runId, agent.id, "APPROVAL", `Waiting for chairman approval: ${action} — ${details}`);
  const deadline = Date.now() + APPROVAL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (ctx.cancelled) return { ok: false, note: "run cancelled" };
    const fresh = await db.approval.findUnique({ where: { id: ap.id } });
    if (fresh && fresh.status !== "PENDING") {
      const ok = fresh.status === "APPROVED" || fresh.status === "AUTO_APPROVED";
      await emit(ctx.runId, agent.id, ok ? "APPROVAL" : "ERROR", `${ok ? "Approved" : "Rejected"} by chairman: ${action}`);
      return { ok, note: ok ? "approved by chairman" : "rejected by chairman" };
    }
    const p = await db.project.findUnique({ where: { id: ctx.projectId }, select: { autoMode: true } });
    if (p?.autoMode && !opts.human) {
      await db.approval.update({
        where: { id: ap.id },
        data: { status: "AUTO_APPROVED", decidedBy: "auto-mode", decidedAt: new Date() },
      });
      await emit(ctx.runId, agent.id, "CRITICAL", `Auto-approved after auto mode was switched on: ${action} — ${details}`);
      return { ok: true, note: "approved automatically" };
    }
    await sleep(2000);
  }
  await db.approval.update({ where: { id: ap.id }, data: { status: "REJECTED", decidedBy: "timeout", decidedAt: new Date() } });
  return { ok: false, note: "approval timed out" };
}

type Line = { authorType: string; authorName: string; content: string };

function render(lines: Line[]) {
  if (!lines.length) return "(nothing said yet)";
  return lines
    .map((l) => `${l.authorType === "CHAIRMAN" ? `${l.authorName} (the human Chairman)` : l.authorName}: ${l.content}`)
    .join("\n\n");
}

async function speak(ctx: CollabCtx, agent: Agent, instruction: string, lines: Line[], maxTokens = 500) {
  if (ctx.tokenLimit > 0 && ctx.tokens > ctx.tokenLimit) return "(skipped: run token limit reached)";
  const company = await companyPrompt(ctx.projectId);
  const res = await llmCreate(ctx.projectId, agent, {
    maxTokens,
    system:
      `You are ${agent.name}, ${agent.role}, taking part in a team meeting.\n${agent.systemPrompt}\n${company}` +
      "Be concise (under ~120 words). Build on what others said, disagree when you have a reason, and give the human Chairman's remarks priority if he has spoken.",
    messages: [{ role: "user", content: `${instruction}\n\nTranscript so far:\n${render(lines)}\n\nYour turn.` }],
  });
  await addTokens(ctx, res.usage, agent.id, res.cost);
  return res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

async function transcript(meetingId: string): Promise<Line[]> {
  return db.message.findMany({ where: { meetingId }, orderBy: { createdAt: "asc" }, select: { authorType: true, authorName: true, content: true } });
}

/** Structured meeting: fixed rounds, each participant speaks in turn, convener records the decision. */
export async function runMeeting(ctx: CollabCtx, convener: Agent, topic: string, names: string[], question: string) {
  if (ctx.meetings >= MAX_MEETINGS_PER_RUN) return "Error: meeting limit for this run reached. Decide yourself.";
  const picked = [...new Set(names)]
    .map((n) => ctx.agents.find((a) => a.name === n))
    .filter((a): a is Agent => !!a && a.id !== convener.id)
    .slice(0, MAX_PARTICIPANTS);
  if (!picked.length) return "Error: no valid participants. Use exact agent names from the team.";
  ctx.meetings++;

  const meeting = await db.meeting.create({ data: { projectId: ctx.projectId, runId: ctx.runId, topic, convener: convener.name } });
  await emit(ctx.runId, convener.id, "MEETING", `${meeting.id}::${topic}`);
  const post = (authorType: string, authorName: string, agentId: string | null, content: string) =>
    db.message.create({ data: { projectId: ctx.projectId, meetingId: meeting.id, authorType, authorName, agentId, content } });

  await post("SYSTEM", "Meeting", null, `${convener.name} opened a meeting. Topic: ${topic}. Question: ${question}. Participants: ${[convener, ...picked].map((a) => a.name).join(", ")}.`);
  const instr = `Meeting topic: ${topic}\nDecision needed: ${question}`;

  for (let round = 1; round <= MEETING_ROUNDS; round++) {
    for (const p of picked) {
      if (ctx.cancelled) break;
      const text = await speak(ctx, p, `${instr}\nRound ${round} of ${MEETING_ROUNDS}.`, await transcript(meeting.id));
      await post("AGENT", p.name, p.id, text || "(no comment)");
    }
  }
  const decision = await speak(
    ctx,
    convener,
    `${instr}\nYou convened this meeting. Weigh everyone's input (especially the Chairman's, if any) and state the final decision in 2-4 sentences starting with "Decision:".`,
    await transcript(meeting.id),
    600,
  );
  await post("AGENT", convener.name, convener.id, decision);
  await db.meeting.update({ where: { id: meeting.id }, data: { status: "DECIDED", decision, finishedAt: new Date() } });
  return `Meeting concluded. ${decision}`;
}
