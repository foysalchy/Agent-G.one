import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, handle, requireProject } from "@/lib/auth";
import { isBusy, replyToChairman } from "@/lib/meetingLive";

async function load(id: string) {
  const meeting = await db.meeting.findUnique({ where: { id } });
  if (!meeting) throw new HttpError(404, "Meeting not found");
  return meeting;
}

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/meetings/[id]">) => {
  const { id } = await ctx.params;
  const meeting = await load(id);
  await requireProject(meeting.projectId);
  const messages = await db.message.findMany({ where: { meetingId: id }, orderBy: { createdAt: "asc" } });
  const ids: string[] = JSON.parse(meeting.participants || "[]");
  const people = ids.length ? await db.agent.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, persona: true, role: true } }) : [];
  // agents that appear in the transcript (run-driven meetings have no participant list)
  const speakers = await db.agent.findMany({ where: { projectId: meeting.projectId }, select: { id: true, name: true, persona: true, role: true } });
  return Response.json({ meeting, messages, people: people.length ? people : speakers, busy: isBusy(id) });
});

// The Chairman (or any member) speaks. In a live meeting the agents answer (tag @Name to ask one person).
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/meetings/[id]">) => {
  const { id } = await ctx.params;
  const meeting = await load(id);
  const { user } = await requireProject(meeting.projectId, "MEMBER");
  if (meeting.status !== "OPEN") return Response.json({ error: "Meeting has already ended" }, { status: 400 });
  const parsed = z
    .object({ content: z.string().max(4000).default(""), attachments: z.array(z.string().max(200)).max(4).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.content.trim() && !parsed.data.attachments?.length)) return Response.json({ error: "Message required" }, { status: 400 });
  const att = (parsed.data.attachments ?? []).filter((p) => /^(assets\/[\w./ -]+|\.qa\/\d+\.png)$/.test(p) && !p.includes(".."));
  const m = await db.message.create({
    data: {
      projectId: meeting.projectId,
      meetingId: id,
      authorType: "CHAIRMAN",
      authorName: user.name,
      content: parsed.data.content.trim() || "(shared something)",
      attachments: att.length ? JSON.stringify(att) : "",
    },
  });
  let started = false;
  let note = "";
  if (meeting.live) {
    try {
      started = replyToChairman(id, parsed.data.content);
      if (!started) note = "The team is still talking; they will read your message after their current turn.";
    } catch (e) {
      note = e instanceof Error ? e.message : "Agents could not reply";
    }
  }
  return Response.json({ message: m, started, note });
});
