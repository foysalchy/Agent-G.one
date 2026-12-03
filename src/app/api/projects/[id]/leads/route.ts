import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { addWebsites, startWebsiteList } from "@/lib/manualLeads";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/leads">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const [leads, emails, all] = await Promise.all([
    db.lead.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 500 }),
    db.emailLog.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.emailLog.findMany({ where: { projectId: id, leadId: { not: null } }, orderBy: { createdAt: "asc" }, select: { leadId: true, direction: true, createdAt: true } }),
  ]);
  // per lead: how much went out and came back, and when last
  const mail: Record<string, { sent: number; replies: number; last: Date }> = {};
  for (const e of all) {
    const m = (mail[e.leadId!] ??= { sent: 0, replies: 0, last: e.createdAt });
    if (e.direction === "OUT") m.sent++;
    else m.replies++;
    m.last = e.createdAt;
  }
  return Response.json({ leads, emails, mail });
});

// Add websites by hand and put the sales team on them
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/leads">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const p = z.object({ websites: z.string().trim().min(3).max(5000) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Write at least one website" }, { status: 400 });
  try {
    const result = await addWebsites(id, p.data.websites);
    const cycle = result.added ? await startWebsiteList(id) : null;
    return Response.json({ ...result, cycle });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not add" }, { status: 400 });
  }
});
