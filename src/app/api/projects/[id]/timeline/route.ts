import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";

// Chairman's audit timeline: every critical action (esp. ones done without asking) and every meeting decision.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/timeline">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const [approvals, meetings] = await Promise.all([
    db.approval.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.meeting.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const items = [
    ...approvals.map((a) => ({
      kind: "CRITICAL" as const,
      id: a.id,
      runId: a.runId,
      at: a.createdAt,
      agent: a.agentName,
      title: a.action,
      detail: a.details,
      status: a.status,
      decidedBy: a.decidedBy,
    })),
    ...meetings.map((m) => ({
      kind: "MEETING" as const,
      id: m.id,
      runId: m.runId,
      at: m.createdAt,
      agent: m.convener,
      title: m.topic,
      detail: m.decision ?? "(in progress)",
      status: m.status,
      decidedBy: null,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  return Response.json(items);
});
