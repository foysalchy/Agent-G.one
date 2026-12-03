import { db } from "@/lib/db";
import { handle, requireMember } from "@/lib/auth";
import { PRICE_IN, PRICE_OUT, costUsd } from "@/lib/usage";

const DAYS = 14;
const day = (d: Date) => d.toISOString().slice(0, 10);

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/workspaces/[id]/overview">) => {
  const { id } = await ctx.params;
  await requireMember(id);
  const ws = await db.workspace.findUniqueOrThrow({ where: { id } });
  const projects = await db.project.findMany({ where: { workspaceId: id }, select: { id: true, name: true, autoMode: true } });
  const pids = projects.map((p) => p.id);
  const pname = new Map(projects.map((p) => [p.id, p.name]));

  const runs = await db.run.findMany({ where: { projectId: { in: pids } }, select: { id: true, projectId: true, goal: true, status: true, source: true, tokensIn: true, tokensOut: true, costUsd: true, createdAt: true } });
  const rcost = (r: { costUsd: number; tokensIn: number; tokensOut: number }) => (r.costUsd > 0 ? r.costUsd : costUsd(r.tokensIn, r.tokensOut));
  const sum = (rs: typeof runs) => rs.reduce((a, r) => ({ i: a.i + r.tokensIn, o: a.o + r.tokensOut, c: a.c + rcost(r) }), { i: 0, o: 0, c: 0 });
  const all = sum(runs);
  const since24 = Date.now() - 24 * 3600 * 1000;
  const last24 = sum(runs.filter((r) => r.createdAt.getTime() >= since24));

  // daily token series for the last DAYS days (a run counts on the day it started)
  const series: { date: string; tokens: number; cost: number; runs: number }[] = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = day(new Date(Date.now() - i * 24 * 3600 * 1000));
    const rs = runs.filter((r) => day(r.createdAt) === d);
    const s = sum(rs);
    series.push({ date: d, tokens: s.i + s.o, cost: s.c, runs: rs.length });
  }

  // who is working on what right now
  const running = runs.filter((r) => r.status === "RUNNING");
  const evs = running.length
    ? await db.event.findMany({ where: { runId: { in: running.map((r) => r.id) }, type: { in: ["START", "DONE"] }, agentId: { not: null } }, orderBy: { createdAt: "asc" } })
    : [];
  const agents = await db.agent.findMany({ where: { projectId: { in: pids } }, select: { id: true, name: true, role: true, projectId: true } });
  const aname = new Map(agents.map((a) => [a.id, a]));
  const live = new Map<string, { agentId: string; runId: string; task: string; since: Date }>();
  for (const e of evs) {
    const key = `${e.runId}:${e.agentId}`;
    if (e.type === "START") live.set(key, { agentId: e.agentId!, runId: e.runId, task: e.content, since: e.createdAt });
    else live.delete(key);
  }
  const working = [...live.values()].map((w) => {
    const a = aname.get(w.agentId);
    const run = running.find((r) => r.id === w.runId)!;
    return { agentId: w.agentId, agent: a?.name ?? "?", role: a?.role ?? "", project: pname.get(run.projectId) ?? "", runId: w.runId, task: w.task.replace(/\s+/g, " ").slice(0, 140), since: w.since };
  });

  // last assignment per agent (for the idle ones)
  const lastStarts = await db.event.findMany({ where: { type: "START", agentId: { in: agents.map((a) => a.id) } }, orderBy: { createdAt: "desc" }, take: 600, select: { agentId: true, content: true, createdAt: true } });
  const lastTask = new Map<string, { task: string; at: Date }>();
  for (const e of lastStarts) if (e.agentId && !lastTask.has(e.agentId)) lastTask.set(e.agentId, { task: e.content.replace(/\s+/g, " ").slice(0, 110), at: e.createdAt });
  const liveIds = new Set(working.map((w) => w.agentId));
  const roster = agents.map((a) => ({ id: a.id, name: a.name, role: a.role, project: pname.get(a.projectId) ?? "", working: liveIds.has(a.id), last: lastTask.get(a.id)?.task ?? "", lastAt: lastTask.get(a.id)?.at ?? null }));

  const [leads, mailsToday, pending] = await Promise.all([
    db.lead.count({ where: { projectId: { in: pids } } }),
    db.emailLog.count({ where: { projectId: { in: pids }, direction: "OUT", createdAt: { gte: new Date(since24) } } }),
    db.approval.count({ where: { projectId: { in: pids }, status: "PENDING" } }),
  ]);

  const spent = all.c;
  const sinceCredit = Math.max(0, spent - ws.creditBaseline);
  return Response.json({
    prices: { in: PRICE_IN, out: PRICE_OUT },
    totals: { tokens: all.i + all.o, tokensIn: all.i, tokensOut: all.o, costUsd: spent, runs: runs.length },
    last24h: { tokens: last24.i + last24.o, costUsd: last24.c },
    credit: { loaded: ws.creditUsd, spentSince: sinceCredit, remaining: ws.creditUsd > 0 ? Math.max(0, ws.creditUsd - sinceCredit) : null },
    agentsTotal: agents.length,
    workingNow: working.length,
    runningRuns: running.map((r) => ({ id: r.id, project: pname.get(r.projectId), goal: r.goal.slice(0, 120), source: r.source })),
    working,
    roster,
    series,
    leads,
    emails24h: mailsToday,
    pendingApprovals: pending,
  });
});
