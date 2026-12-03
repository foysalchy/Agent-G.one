import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { expandTeam } from "@/lib/library";
import { addAgents } from "@/lib/teamBuilder";
import { defaultModelOf, getAi, suggestModel } from "@/lib/aikeys";

// Attach a whole built-in team (department) under an existing agent, e.g. the CEO.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/teams">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const parsed = z.object({ teamId: z.string(), parentId: z.string(), models: z.record(z.string(), z.string().max(120)).optional(), smartMix: z.boolean().optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "teamId and parentId required" }, { status: 400 });
  const team = expandTeam(parsed.data.teamId);
  if (!team) return Response.json({ error: "Unknown team" }, { status: 400 });
  const ai = await getAi(id);
  const parent = await db.agent.findFirst({ where: { id: parsed.data.parentId, projectId: id } });
  if (!parent) return Response.json({ error: "Parent agent not in this project" }, { status: 400 });
  const created = await db.$transaction((tx) => addAgents(tx, id, team.agents, parent.id, { models: parsed.data.models, defaultModel: defaultModelOf(ai), ...(parsed.data.smartMix ? { suggest: (role: string) => suggestModel(role, ai) } : {}) }));
  return Response.json({ added: created.length, agents: created });
});
