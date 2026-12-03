import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, handle, requireProject } from "@/lib/auth";
import { parseModel } from "@/lib/aikeys";

// Rename an agent's personal name (e.g. "Alex") and/or move the agent under another manager (drag & drop in the Team view).
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/agents/[id]">) => {
  const { id } = await ctx.params;
  const agent = await db.agent.findUnique({ where: { id } });
  if (!agent) throw new HttpError(404, "Agent not found");
  await requireProject(agent.projectId, "MEMBER");
  const parsed = z
    .object({ persona: z.string().trim().min(1).max(40).optional(), parentId: z.string().optional(), model: z.string().trim().min(3).max(120).optional(), systemPrompt: z.string().trim().min(1).max(8000).optional() })
    .refine((v) => v.persona !== undefined || v.parentId !== undefined || v.model !== undefined || v.systemPrompt !== undefined)
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Send a name (max 40 characters) or a new manager" }, { status: 400 });

  const data: { persona?: string; parentId?: string; model?: string; systemPrompt?: string } = {};
  if (parsed.data.systemPrompt) data.systemPrompt = parsed.data.systemPrompt;
  if (parsed.data.persona) data.persona = parsed.data.persona;
  if (parsed.data.model) {
    const { provider, model } = parseModel(parsed.data.model);
    if (!model) return Response.json({ error: "Pick a model" }, { status: 400 });
    data.model = `${provider}:${model}`;
  }

  if (parsed.data.parentId) {
    if (!agent.parentId) return Response.json({ error: "The top person (CEO) cannot be moved under someone else" }, { status: 400 });
    if (parsed.data.parentId === agent.id) return Response.json({ error: "An agent cannot report to themselves" }, { status: 400 });
    const all = await db.agent.findMany({ where: { projectId: agent.projectId }, select: { id: true, parentId: true } });
    const byId = new Map(all.map((a) => [a.id, a]));
    if (!byId.has(parsed.data.parentId)) return Response.json({ error: "That manager is not in this project" }, { status: 400 });
    // moving under one of your own reports would create a loop
    for (let cur = byId.get(parsed.data.parentId); cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      if (cur.id === agent.id) return Response.json({ error: "You cannot move someone under their own team member" }, { status: 400 });
    }
    const dup = await db.agent.findFirst({ where: { projectId: agent.projectId, parentId: parsed.data.parentId, name: agent.name, NOT: { id } } });
    if (dup) return Response.json({ error: `${dup.persona || dup.name} already has a ${agent.name} on their team` }, { status: 409 });
    data.parentId = parsed.data.parentId;
  }
  return Response.json(await db.agent.update({ where: { id }, data }));
});
