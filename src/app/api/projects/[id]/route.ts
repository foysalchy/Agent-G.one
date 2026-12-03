import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { cancelRun } from "@/lib/engine";
import { deleteProjectDir } from "@/lib/projectfs";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]">) => {
  const { id } = await ctx.params;
  const { project, member } = await requireProject(id);
  return Response.json({
    id: project.id,
    name: project.name,
    autoMode: project.autoMode,
    meetingsEnabled: project.meetingsEnabled,
    browserEnabled: project.browserEnabled,
    runTokenLimit: project.runTokenLimit,
    role: member.role,
  });
});

// Project settings are the Chairman's (owner/admin) call.
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = z
    .object({ name: z.string().trim().min(1).max(80).optional(), autoMode: z.boolean().optional(), meetingsEnabled: z.boolean().optional(), browserEnabled: z.boolean().optional(), runTokenLimit: z.number().int().min(0).max(1_000_000_000).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid settings" }, { status: 400 });
  const p = await db.project.update({ where: { id }, data: parsed.data });
  return Response.json({ name: p.name, autoMode: p.autoMode, meetingsEnabled: p.meetingsEnabled, browserEnabled: p.browserEnabled, runTokenLimit: p.runTokenLimit });
});

export const DELETE = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const activeRuns = await db.run.findMany({ where: { projectId: id, status: "RUNNING" }, select: { id: true } });
  for (const r of activeRuns) cancelRun(r.id);
  await db.project.delete({ where: { id } });
  await deleteProjectDir(id);
  return Response.json({ ok: true });
});
