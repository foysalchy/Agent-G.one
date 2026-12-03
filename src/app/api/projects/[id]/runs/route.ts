import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { startRun } from "@/lib/engine";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/runs">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await db.run.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 30 }));
});

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/runs">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const parsed = z.object({ goal: z.string().min(1).max(8000), agentId: z.string().max(60).optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Goal required" }, { status: 400 });
  try {
    const { goal, agentId } = parsed.data;
    if (!agentId) return Response.json(await startRun(id, goal));
    const agent = await db.agent.findFirst({ where: { id: agentId, projectId: id } });
    if (!agent) return Response.json({ error: "That person is not in this project" }, { status: 400 });
    const run = await startRun(id, `${agent.persona || agent.name}: ${goal}`, goal, "MANUAL", agent.id);
    return Response.json(run);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not start" }, { status: 400 });
  }
});
