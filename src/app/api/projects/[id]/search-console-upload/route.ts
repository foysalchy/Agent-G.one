import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { MAX_UPLOAD } from "@/lib/assets";
import { exportHistory, readExport, saveExport } from "@/lib/searchExport";
import { startWeeklyCycle } from "@/lib/weeklyCycle";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/search-console-upload">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const [history, project, queued, lastRun] = await Promise.all([
    exportHistory(id),
    db.project.findUniqueOrThrow({ where: { id }, select: { dailyClickTarget: true } }),
    db.schedule.findFirst({ where: { projectId: id, name: { startsWith: "Once: Search Console" }, enabled: true }, select: { id: true } }),
    db.run.findFirst({ where: { projectId: id, OR: [{ goal: { startsWith: "Weekly Search Console cycle" } }, { goal: { startsWith: "WEEKLY SEARCH CONSOLE CYCLE" } }] }, orderBy: { createdAt: "desc" }, select: { id: true, status: true, result: true } }),
  ]);
  return Response.json({ history, target: project.dailyClickTarget, queued: !!queued, lastRun });
});

// The zip (or CSV files) from Search Console's "Export → Download CSV". Saving it starts the team.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/search-console-upload">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const form = await req.formData().catch(() => null);
  if (form?.get("again")) return Response.json({ cycle: await startWeeklyCycle(id) });
  const files = form?.getAll("file").filter((f): f is File => f instanceof File).slice(0, 10) ?? [];
  if (!files.length) return Response.json({ error: "No file received" }, { status: 400 });
  let saved;
  try {
    if (files.reduce((a, f) => a + f.size, 0) > MAX_UPLOAD) throw new Error("Upload is larger than 10 MB");
    const csvs = [];
    for (const f of files) csvs.push(...(await readExport(f.name, Buffer.from(await f.arrayBuffer()))));
    saved = await saveExport(id, csvs);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
  return Response.json({ ...saved, cycle: await startWeeklyCycle(id) });
});

export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/search-console-upload">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const p = z.object({ target: z.number().int().min(0).max(10_000_000) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Enter a whole number" }, { status: 400 });
  await db.project.update({ where: { id }, data: { dailyClickTarget: p.data.target } });
  return Response.json({ ok: true });
});
