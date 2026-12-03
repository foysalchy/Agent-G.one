import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { PROVIDERS, getAi, parseModel, publicAi, saveAi, type AiSettings } from "@/lib/aikeys";
import { callCost } from "@/lib/usage";

// Which AI providers are connected for this workspace (never the keys themselves) and how many agents use each.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/ai">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const ai = await getAi(id);
  const agents = await db.agent.findMany({ where: { projectId: id }, select: { model: true } });
  const use: Record<string, number> = {};
  for (const a of agents) use[parseModel(a.model).provider] = (use[parseModel(a.model).provider] ?? 0) + 1;
  return Response.json({ ...publicAi(ai), use, example: { model: ai.defaultModel, perMillion: callCost(ai.defaultModel ?? "claude-sonnet-5-5", 1_000_000, 0) } });
});

const schema = z.object({
  keys: z.record(z.string(), z.string().max(400).nullable()).optional(), // blank string keeps, null removes
  defaultModel: z.string().max(120).optional(),
  image: z.object({ provider: z.enum(["openai", "gemini"]), model: z.string().max(100).optional() }).nullable().optional(),
});

// Provider keys are shared by every project in the workspace and are managed by the Chairman (owner/admin).
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/ai">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid AI settings" }, { status: 400 });
  const cur = await getAi(id);
  const next: AiSettings = { keys: { ...cur.keys }, defaultModel: cur.defaultModel, image: cur.image };
  for (const [p, v] of Object.entries(parsed.data.keys ?? {})) {
    if (!(PROVIDERS as string[]).includes(p)) continue;
    if (v === null) delete next.keys[p as keyof typeof next.keys];
    else if (v.trim()) next.keys[p as keyof typeof next.keys] = v.trim();
  }
  if (parsed.data.defaultModel) {
    const m = parseModel(parsed.data.defaultModel);
    next.defaultModel = `${m.provider}:${m.model}`;
  }
  if (parsed.data.image === null) delete next.image;
  else if (parsed.data.image) next.image = parsed.data.image;
  await saveAi(cur.workspaceId, next);
  return Response.json(publicAi(next));
});
