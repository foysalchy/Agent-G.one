import type { Prisma } from "@prisma/client";
import type { AgentSpec } from "./templates";
import { pickPersona } from "./personas";

/** Creates a group of agents (parents listed before children). The first spec attaches to `parentId`. Names stay unique per project. */
export interface ModelOpts {
  models?: Record<string, string>; // spec key -> "provider:model"
  suggest?: (role: string) => string; // smart mix by role
  defaultModel?: string;
}

export async function addAgents(tx: Prisma.TransactionClient, projectId: string, specs: AgentSpec[], parentId: string | null, opts: ModelOpts = {}) {
  const taken = new Set((await tx.agent.findMany({ where: { projectId }, select: { name: true } })).map((a) => a.name.toLowerCase()));
  const personas = new Set((await tx.agent.findMany({ where: { projectId }, select: { persona: true } })).map((a) => a.persona.toLowerCase()));
  const ids = new Map<string, string>();
  const created: { id: string; name: string }[] = [];
  for (const sp of specs) {
    let name = sp.name;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${sp.name} ${n}`;
    taken.add(name.toLowerCase());
    const persona = pickPersona(personas);
    personas.add(persona.toLowerCase());
    const a = await tx.agent.create({
      data: {
        projectId,
        parentId: sp.parent ? ids.get(sp.parent) : parentId,
        name,
        persona,
        role: sp.role,
        systemPrompt: sp.prompt,
        model: opts.models?.[sp.key] ?? opts.suggest?.(sp.role) ?? opts.defaultModel ?? process.env.DEFAULT_MODEL ?? "claude-sonnet-5-5",
      },
    });
    ids.set(sp.key, a.id);
    created.push({ id: a.id, name });
  }
  return created;
}
