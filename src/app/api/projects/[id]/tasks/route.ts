import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { answerPrice } from "@/lib/price";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/tasks">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await db.humanTask.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 300 }));
});

export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/tasks">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const body = await req.json().catch(() => null);
  const price = z.object({ id: z.string(), answer: z.string().trim().min(2).max(3000) }).safeParse(body);
  if (price.success) {
    const started = await answerPrice(id, price.data.id, price.data.answer);
    if (!started) return Response.json({ error: "This price task is no longer open" }, { status: 404 });
    return Response.json(started);
  }
  const p = z.object({ id: z.string(), status: z.enum(["OPEN", "DONE"]) }).safeParse(body);
  if (!p.success) return Response.json({ error: "Task and status required" }, { status: 400 });
  const r = await db.humanTask.updateMany({ where: { id: p.data.id, projectId: id }, data: { status: p.data.status, doneAt: p.data.status === "DONE" ? new Date() : null } });
  if (!r.count) return Response.json({ error: "Task not found" }, { status: 404 });
  return Response.json({ ok: true });
});
