import { db } from "@/lib/db";
import { HttpError, handle, requireProject } from "@/lib/auth";
import { listProjectFiles } from "@/lib/engine";

async function loadRun(runId: string) {
  const run = await db.run.findUnique({ where: { id: runId } });
  if (!run) throw new HttpError(404, "Run not found");
  await requireProject(run.projectId);
  return run;
}

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/runs/[id]">) => {
  const { id } = await ctx.params;
  const run = await loadRun(id);
  const [agents, events, files] = await Promise.all([
    db.agent.findMany({ where: { projectId: run.projectId }, orderBy: { createdAt: "asc" } }),
    db.event.findMany({ where: { runId: id }, orderBy: { createdAt: "asc" } }),
    listProjectFiles(run.projectId),
  ]);
  return Response.json({ run, agents, events, files });
});
