import { db } from "./db";
import { dec, enc } from "./secrets";

export type Provider = "anthropic" | "openai" | "deepseek" | "gemini";
export const PROVIDERS: Provider[] = ["anthropic", "openai", "deepseek", "gemini"];

export const PROVIDER_NAME: Record<Provider, string> = { anthropic: "Claude (Anthropic)", openai: "OpenAI (ChatGPT)", deepseek: "DeepSeek", gemini: "Google Gemini" };
export const KEY_HELP: Record<Provider, string> = {
  anthropic: "console.anthropic.com → API Keys (needs prepaid credit)",
  openai: "platform.openai.com → API keys (needs billing)",
  deepseek: "platform.deepseek.com → API keys",
  gemini: "aistudio.google.com → Get API key (has a free tier)",
};
const ENV_KEY: Record<Provider, string> = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", deepseek: "DEEPSEEK_API_KEY", gemini: "GEMINI_API_KEY" };

// Model ids change often, so these are only suggestions: any id the provider offers can be typed in.
export const SUGGESTED: Record<Provider, string[]> = {
  anthropic: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5", "claude-fable-5-2"],
  openai: ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini"],
  deepseek: ["deepseek-chat"],
  gemini: ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-pro-preview", "gemini-3.1-flash-lite"],
};

export interface AiSettings {
  keys: Partial<Record<Provider, string>>;
  defaultModel?: string; // "provider:model"
  image?: { provider: "openai" | "gemini"; model?: string };
}

/** "gemini:gemini-3.5-flash-lite" -> provider + model. A bare id (older agents) means Claude. */
export function parseModel(m: string | null | undefined): { provider: Provider; model: string } {
  const s = (m || process.env.DEFAULT_MODEL || "claude-sonnet-5-5").trim();
  const i = s.indexOf(":");
  if (i > 0 && (PROVIDERS as string[]).includes(s.slice(0, i))) return { provider: s.slice(0, i) as Provider, model: s.slice(i + 1) };
  return { provider: "anthropic", model: s };
}

async function workspaceIdOf(projectId: string) {
  const p = await db.project.findUnique({ where: { id: projectId }, select: { workspaceId: true } });
  if (!p) throw new Error("Project not found");
  return p.workspaceId;
}

export async function getAiByWorkspace(workspaceId: string): Promise<AiSettings> {
  const w = await db.workspace.findUnique({ where: { id: workspaceId }, select: { secrets: true } });
  if (!w?.secrets) return { keys: {} };
  try {
    const j = JSON.parse(dec(w.secrets));
    return { keys: j.keys ?? {}, defaultModel: j.defaultModel, image: j.image };
  } catch {
    return { keys: {} };
  }
}

export async function getAi(projectId: string) {
  const workspaceId = await workspaceIdOf(projectId);
  return { workspaceId, ...(await getAiByWorkspace(workspaceId)) };
}

export async function saveAi(workspaceId: string, ai: AiSettings) {
  await db.workspace.update({ where: { id: workspaceId }, data: { secrets: enc(JSON.stringify(ai)) } });
}

export const keyFor = (ai: AiSettings, p: Provider) => ai.keys[p] || process.env[ENV_KEY[p]] || "";

export function defaultModelOf(ai: AiSettings) {
  return ai.defaultModel || `anthropic:${process.env.DEFAULT_MODEL || "claude-sonnet-5-5"}`;
}

/** What the UI may see: which providers are ready and the last 4 characters of each key. */
export function publicAi(ai: AiSettings) {
  const providers = {} as Record<Provider, { configured: boolean; hint: string; fromEnv: boolean }>;
  for (const p of PROVIDERS) {
    const own = ai.keys[p];
    const env = process.env[ENV_KEY[p]];
    providers[p] = { configured: !!(own || env), hint: own ? `…${own.slice(-4)}` : env ? "from .env" : "", fromEnv: !own && !!env };
  }
  return { providers, defaultModel: defaultModelOf(ai), image: ai.image ?? null, suggested: SUGGESTED, names: PROVIDER_NAME, help: KEY_HELP };
}

/** Cheap models for research/SEO/content-style roles, the default (strong) model for leadership and engineering. */
export function suggestModel(role: string, ai: AiSettings): string {
  const def = defaultModelOf(ai);
  const light = /research|seo|content|writer|copy|social|email|marketer|analyst|assistant|inbox|files|lead researcher|auditor|proposal/i.test(role);
  if (!light) return def;
  if (keyFor(ai, "gemini")) return "gemini:gemini-3.5-flash-lite";
  if (keyFor(ai, "deepseek")) return "deepseek:deepseek-chat";
  if (keyFor(ai, "openai")) return "openai:gpt-4.1-mini";
  return def;
}
