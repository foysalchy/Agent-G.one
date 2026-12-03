import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { PROVIDERS, SUGGESTED, defaultModelOf, getAi, parseModel, type Provider } from "@/lib/aikeys";
import { llmCreate } from "@/lib/llm";

// Sends one tiny request (a few tokens) to prove a provider key works.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/ai/test">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = z.object({ provider: z.string(), model: z.string().max(100).optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success || !(PROVIDERS as string[]).includes(parsed.data.provider)) return Response.json({ error: "Unknown provider" }, { status: 400 });
  const p = parsed.data.provider as Provider;
  const def = parseModel(defaultModelOf(await getAi(id)));
  const model = `${p}:${parsed.data.model || (def.provider === p ? def.model : SUGGESTED[p][0])}`;
  try {
    const r = await llmCreate(id, { model }, { system: "Reply with the single word OK.", messages: [{ role: "user", content: "ping" }], maxTokens: 16 });
    const said = r.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
    return Response.json({ ok: true, message: `Works. ${model} answered “${said.slice(0, 40)}” (${r.usage.input_tokens + r.usage.output_tokens} tokens).` });
  } catch (e) {
    return Response.json({ ok: false, message: e instanceof Error ? e.message : "Failed" });
  }
});
