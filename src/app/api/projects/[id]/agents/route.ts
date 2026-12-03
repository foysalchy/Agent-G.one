import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { ensurePersonas, pickPersona } from "@/lib/personas";
import { defaultModelOf, getAi } from "@/lib/aikeys";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/agents">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  await ensurePersonas(id);
  return Response.json(await db.agent.findMany({ where: { projectId: id }, orderBy: { createdAt: "asc" } }));
});

// Add an agent under a manager (parentId) in this project.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/agents">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const parsed = z
    .object({
      name: z.string().min(1).max(80),
      role: z.string().min(1).max(120),
      systemPrompt: z.string().min(1).max(8000),
      parentId: z.string().nullable(),
      model: z.string().max(100).optional(),
      persona: z.string().max(40).optional(),
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid agent" }, { status: 400 });
  const { parentId } = parsed.data;
  if (parentId) {
    const parent = await db.agent.findFirst({ where: { id: parentId, projectId: id } });
    if (!parent) return Response.json({ error: "Parent agent not in this project" }, { status: 400 });
  } else if (await db.agent.findFirst({ where: { projectId: id, parentId: null } })) {
    return Response.json({ error: "Project already has a CEO; pick a manager" }, { status: 400 });
  }
  const dup = await db.agent.findFirst({ where: { projectId: id, parentId, name: parsed.data.name } });
  if (dup) return Response.json({ error: "A sibling with that name already exists" }, { status: 409 });
  const taken = new Set((await db.agent.findMany({ where: { projectId: id }, select: { persona: true } })).map((a) => a.persona.toLowerCase()));
  const persona = parsed.data.persona?.trim() || pickPersona(taken);
  const agent = await db.agent.create({
    data: { ...parsed.data, persona, projectId: id, model: parsed.data.model || defaultModelOf(await getAi(id)) },
  });
  return Response.json(agent);
});
