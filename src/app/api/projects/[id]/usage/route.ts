import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { costUsd } from "@/lib/usage";

// Per-agent token usage and estimated cost (all time and last 24h).
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/usage">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const rows = await db.agentUsage.findMany({ where: { agent: { projectId: id } } });
  const runs = await db.run.findMany({ where: { projectId: id, createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } }, select: { id: true } });
  const recent = new Set(runs.map((r) => r.id));
  const out: Record<string, { tokensIn: number; tokensOut: number; tokens: number; costUsd: number; tokens24h: number; costUsd24h: number }> = {};
  for (const r of rows) {
    const o = (out[r.agentId] ??= { tokensIn: 0, tokensOut: 0, tokens: 0, costUsd: 0, tokens24h: 0, costUsd24h: 0 });
    o.tokensIn += r.tokensIn;
    o.tokensOut += r.tokensOut;
    o.tokens += r.tokensIn + r.tokensOut;
    const c = r.cost > 0 ? r.cost : costUsd(r.tokensIn, r.tokensOut);
    o.costUsd += c;
    if (recent.has(r.runId)) {
      o.tokens24h += r.tokensIn + r.tokensOut;
      o.costUsd24h += c;
    }
  }
  return Response.json(out);
});
