import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { REPLY_JOB, runsByFlow } from "@/lib/flow";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/schedules">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const rows = await db.schedule.findMany({ where: { projectId: id }, orderBy: { createdAt: "asc" } });
  return Response.json(await Promise.all(rows.map(async (s) => ({ ...s, byFlow: await runsByFlow(s), mailFirst: REPLY_JOB.test(s.name) }))));
});

// Scheduled runs spend tokens unattended, so only the Chairman (owner/admin) creates them.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/schedules">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = z
    .object({
      name: z.string().min(1).max(100),
      goal: z.string().min(10).max(8000),
      intervalMinutes: z.number().int().min(15).max(60 * 24 * 14),
      dailyTokenCap: z.number().int().min(0).max(500_000_000).default(0), // 0 = no limit
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Name, goal (10+ chars) and an interval of at least 15 minutes are required" }, { status: 400 });
  const s = await db.schedule.create({ data: { ...parsed.data, projectId: id, nextRunAt: new Date(Date.now() + parsed.data.intervalMinutes * 60_000) } });
  return Response.json(s);
});
