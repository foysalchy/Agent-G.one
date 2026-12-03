import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { parseModel } from "@/lib/aikeys";

// Change the AI of many agents at once: { models: { agentId: "provider:model" } }
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/agent-models">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const p = z.object({ models: z.record(z.string(), z.string().trim().min(3).max(120)) }).safeParse(await req.json().catch(() => null));
  const entries = p.success ? Object.entries(p.data.models) : [];
  if (!entries.length || entries.length > 300) return Response.json({ error: "Choose the agents and a model" }, { status: 400 });
  const byModel = new Map<string, string[]>();
  for (const [agentId, value] of entries) {
    const { provider, model } = parseModel(value);
    if (!model) return Response.json({ error: "Pick a model" }, { status: 400 });
    const full = `${provider}:${model}`;
    byModel.set(full, [...(byModel.get(full) ?? []), agentId]);
  }
  // only agents of this project are touched
  const results = await db.$transaction([...byModel].map(([model, ids]) => db.agent.updateMany({ where: { projectId: id, id: { in: ids } }, data: { model } })));
  return Response.json({ changed: results.reduce((a, r) => a + r.count, 0) });
});
