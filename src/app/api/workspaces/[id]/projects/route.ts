import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireMember } from "@/lib/auth";
import { TEAM_TEMPLATES } from "@/lib/templates";
import { expandTeam } from "@/lib/library";
import { addAgents } from "@/lib/teamBuilder";
import { defaultModelOf, getAiByWorkspace, suggestModel } from "@/lib/aikeys";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/workspaces/[id]/projects">) => {
  const { id } = await ctx.params;
  await requireMember(id);
  const projects = await db.project.findMany({
    where: { workspaceId: id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { agents: true, runs: true } } },
  });
  return Response.json(projects);
});

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/workspaces/[id]/projects">) => {
  const { id } = await ctx.params;
  await requireMember(id, "MEMBER");
  const parsed = z
    .object({ name: z.string().min(1).max(120), description: z.string().max(2000).default(""), template: z.string(), smartMix: z.union([z.boolean(), z.string()]).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Name and template required" }, { status: 400 });
  const tpl = TEAM_TEMPLATES.find((t) => t.id === parsed.data.template);
  if (!tpl) return Response.json({ error: "Unknown template" }, { status: 400 });

  const ai = await getAiByWorkspace(id);
  const mix = parsed.data.smartMix === true || parsed.data.smartMix === "on" || parsed.data.smartMix === "true";
  const opts = { defaultModel: defaultModelOf(ai), ...(mix ? { suggest: (role: string) => suggestModel(role, ai) } : {}) };
  const project = await db.$transaction(async (tx) => {
    const p = await tx.project.create({
      data: { workspaceId: id, name: parsed.data.name, description: parsed.data.description, template: tpl.id },
    });
    const [ceo] = await addAgents(tx, p.id, tpl.agents, null, opts);
    for (const dep of tpl.departments ?? []) {
      const team = expandTeam(dep);
      if (team && ceo) await addAgents(tx, p.id, team.agents, ceo.id, opts);
    }
    return p;
  }, { timeout: 30_000 });
  return Response.json(project);
});
