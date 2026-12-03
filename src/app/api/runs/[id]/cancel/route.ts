import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { cancelRun } from "@/lib/engine";

export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/runs/[id]/cancel">) => {
  const { id } = await ctx.params;
  const run = await db.run.findUnique({ where: { id } });
  if (!run) return Response.json({ error: "Run not found" }, { status: 404 });
  await requireProject(run.projectId, "MEMBER");
  const was = cancelRun(id);
  if (!was && run.status === "RUNNING") {
    // orphaned (server restarted); close it out
    await db.run.update({ where: { id }, data: { status: "CANCELLED", finishedAt: new Date() } });
  }
  return Response.json({ ok: true });
});
