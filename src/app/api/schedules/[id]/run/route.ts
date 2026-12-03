import { HttpError, handle, requireProject } from "@/lib/auth";
import { db } from "@/lib/db";
import { fire } from "@/lib/scheduler";

// Run a schedule right now (still skips if a run is already in progress).
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/schedules/[id]/run">) => {
  const { id } = await ctx.params;
  const s = await db.schedule.findUnique({ where: { id } });
  if (!s) throw new HttpError(404, "Schedule not found");
  await requireProject(s.projectId, "ADMIN");
  return Response.json({ note: await fire(id, true) });
});
