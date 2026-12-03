import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { runsByFlow } from "@/lib/flow";
import { PROVIDERS, PROVIDER_NAME, SUGGESTED, getAi, keyFor, parseModel, defaultModelOf } from "@/lib/aikeys";

// "Is my team working right now, and if not, why?"
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/status">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const [running, last, jobs, agents] = await Promise.all([
    db.run.findFirst({
      where: { projectId: id, status: "RUNNING" },
      orderBy: { createdAt: "desc" },
      select: { id: true, goal: true, createdAt: true, events: { orderBy: { createdAt: "desc" }, take: 1, select: { content: true, createdAt: true, agent: { select: { name: true, persona: true } } } } },
    }),
    db.run.findFirst({ where: { projectId: id }, orderBy: { createdAt: "desc" }, select: { id: true, goal: true, status: true, result: true, createdAt: true, finishedAt: true } }),
    db.schedule.findMany({ where: { projectId: id, enabled: true }, orderBy: { nextRunAt: "asc" }, select: { projectId: true, name: true, nextRunAt: true } }),
    db.agent.findMany({ where: { projectId: id }, select: { id: true, model: true } }),
  ]);

  // an AI account problem can be fixed from here: move the affected agents to another AI that has a key
  let fix: { from: string; ids: string[]; to: string; toName: string } | null = null;
  const reason = !running && last?.status === "FAILED" ? (last.result ?? "") : "";
  if (/has no credit left|API key was rejected|No .+ API key/i.test(reason)) {
    const broken = PROVIDERS.find((p) => reason.includes(PROVIDER_NAME[p]));
    if (broken) {
      const ai = await getAi(id);
      const def = parseModel(defaultModelOf(ai));
      const other = def.provider !== broken && keyFor(ai, def.provider) ? def : PROVIDERS.filter((p) => p !== broken && keyFor(ai, p)).map((p) => ({ provider: p, model: SUGGESTED[p][0] }))[0];
      if (other) fix = { from: PROVIDER_NAME[broken], ids: agents.filter((a) => parseModel(a.model).provider === broken).map((a) => a.id), to: `${other.provider}:${other.model}`, toName: `${PROVIDER_NAME[other.provider]} (${other.model})` };
    }
  }

  let next: { name: string; nextRunAt: Date } | null = null;
  for (const j of jobs) {
    if (await runsByFlow(j)) continue;
    next = { name: j.name, nextRunAt: j.nextRunAt };
    break;
  }

  const e = running?.events[0];
  return Response.json({
    running: running ? { id: running.id, goal: running.goal.slice(0, 140), since: running.createdAt, step: e ? { who: e.agent?.persona || e.agent?.name || "System", text: e.content.replace(/\s+/g, " ").slice(0, 160), at: e.createdAt } : null } : null,
    last: last ? { id: last.id, goal: last.goal.slice(0, 140), status: last.status, reason: reason.slice(0, 260), at: last.finishedAt ?? last.createdAt } : null,
    next,
    fix,
  });
});
