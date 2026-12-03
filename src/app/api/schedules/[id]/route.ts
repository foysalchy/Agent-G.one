import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, handle, requireProject } from "@/lib/auth";

async function load(id: string) {
  const s = await db.schedule.findUnique({ where: { id } });
  if (!s) throw new HttpError(404, "Schedule not found");
  await requireProject(s.projectId, "ADMIN");
  return s;
}

export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/schedules/[id]">) => {
  const { id } = await ctx.params;
  const s = await load(id);
  const parsed = z
    .object({ enabled: z.boolean().optional(), goal: z.string().min(10).max(8000).optional(), intervalMinutes: z.number().int().min(15).max(60 * 24 * 14).optional(), dailyTokenCap: z.number().int().min(0).max(500_000_000).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid schedule" }, { status: 400 });
  const data = { ...parsed.data, ...(parsed.data.enabled && !s.enabled ? { nextRunAt: new Date(Date.now() + (parsed.data.intervalMinutes ?? s.intervalMinutes) * 60_000) } : {}) };
  return Response.json(await db.schedule.update({ where: { id }, data }));
});

export const DELETE = handle(async (_req: Request, ctx: RouteContext<"/api/schedules/[id]">) => {
  const { id } = await ctx.params;
  await load(id);
  await db.schedule.delete({ where: { id } });
  return Response.json({ ok: true });
});
