import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { replyInChat } from "@/lib/chat";
import { notifyRun } from "@/lib/engine";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/chat">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const msgs = await db.message.findMany({ where: { projectId: id, meetingId: null }, orderBy: { createdAt: "asc" }, take: 300 });
  return Response.json(msgs);
});

// Post the Chairman's message; the CEO (and CTO) reply before this returns.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/chat">) => {
  const { id } = await ctx.params;
  const { user } = await requireProject(id, "MEMBER");
  const parsed = z.object({ content: z.string().max(30000).default(""), attachments: z.array(z.string().max(200)).max(4).optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Message required" }, { status: 400 });
  const att = (parsed.data.attachments ?? []).filter((p) => /^assets\/[\w./ -]+$/.test(p) && !p.includes(".."));
  if (!parsed.data.content.trim() && !att.length) return Response.json({ error: "Message required" }, { status: 400 });
  await db.message.create({ data: { projectId: id, authorType: "CHAIRMAN", authorName: user.name, content: parsed.data.content.trim() || "(attachment)", attachments: att.length ? JSON.stringify(att) : "" } });
  const delivered = parsed.data.content.trim() ? notifyRun(id, parsed.data.content) : false;
  try {
    await replyInChat(id);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Agents could not reply" }, { status: 502 });
  }
  return Response.json({ ok: true, deliveredToRun: delivered });
});
