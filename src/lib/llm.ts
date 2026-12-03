/* eslint-disable @typescript-eslint/no-explicit-any */
import Anthropic from "@anthropic-ai/sdk";
import { getAi, keyFor, parseModel, PROVIDER_NAME, type Provider } from "./aikeys";
import { callCost } from "./usage";

/**
 * One interface for every AI provider. Conversations are kept in Anthropic's message format everywhere in the app
 * (text, tool_use, tool_result, image blocks); this file translates to and from OpenAI, DeepSeek and Gemini.
 */
export interface LlmParams {
  system: string;
  messages: Anthropic.MessageParam[];
  tools?: Anthropic.Tool[];
  maxTokens: number;
}
export interface LlmResult {
  content: (Anthropic.TextBlock | Anthropic.ToolUseBlock)[];
  stop_reason: "tool_use" | "end_turn" | "max_tokens";
  usage: { input_tokens: number; output_tokens: number };
  cost: number;
  model: string; // "provider:model" actually used
}

const BASE: Record<string, string> = {
  openai: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
  deepseek: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
  gemini: process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta",
};

const rid = () => Math.random().toString(36).slice(2, 10);
const sanitizeStr = (s: string) => s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
function sanitizeJson<T>(v: T): T {
  if (typeof v === "string") return sanitizeStr(v) as unknown as T;
  if (Array.isArray(v)) return v.map(sanitizeJson) as unknown as T;
  if (v && typeof v === "object") {
    const out: any = {};
    for (const [k, val] of Object.entries(v)) out[k] = sanitizeJson(val);
    return out;
  }
  return v;
}
const toolText = (c: any): string => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b.type === "text").map((b) => b.text).join("\n") : "");
const toolImages = (c: any): any[] => (Array.isArray(c) ? c.filter((b) => b.type === "image") : []);

async function post(url: string, headers: Record<string, string>, body: unknown, label: string) {
  const res = await fetch(url, { method: "POST", signal: AbortSignal.timeout(180_000), headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  let j: any = {};
  try {
    j = JSON.parse(text);
  } catch {
    /* not json */
  }
  if (!res.ok) throw new Error(`${label}: ${j.error?.message ?? j.error ?? text.slice(0, 200) ?? res.status}`);
  return j;
}

// ---------------- OpenAI & DeepSeek (chat completions) ----------------

function toOpenAi(system: string, messages: Anthropic.MessageParam[], vision: boolean) {
  const out: any[] = [{ role: "system", content: system }];
  const img = (b: any) => (vision ? { type: "image_url", image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } } : { type: "text", text: "[an image was shared, but this model cannot see images]" });
  for (const m of messages) {
    if (typeof m.content === "string") {
      out.push({ role: m.role, content: m.content });
      continue;
    }
    const blocks = m.content as any[];
    if (m.role === "assistant") {
      const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      const calls = blocks.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
      out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    // user: tool results first (must directly follow the assistant tool_calls), then everything else
    const extra: any[] = [];
    for (const b of blocks.filter((x) => x.type === "tool_result")) {
      out.push({ role: "tool", tool_call_id: b.tool_use_id, content: toolText(b.content) || "(done)" });
      for (const im of toolImages(b.content)) extra.push(img(im));
    }
    const parts = [...blocks.filter((x) => x.type === "text").map((x) => ({ type: "text", text: x.text })), ...blocks.filter((x) => x.type === "image").map(img), ...extra];
    if (parts.length) out.push({ role: "user", content: parts });
  }
  return out;
}

async function callOpenAiLike(provider: "openai" | "deepseek", key: string, model: string, p: LlmParams) {
  const body: any = { model, messages: toOpenAi(p.system, p.messages, provider === "openai") };
  if (provider === "openai") body.max_completion_tokens = p.maxTokens;
  else body.max_tokens = p.maxTokens;
  if (p.tools?.length) body.tools = p.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  const j = await post(`${BASE[provider]}/${provider === "openai" ? "chat/completions" : "chat/completions"}`, { authorization: `Bearer ${key}` }, body, PROVIDER_NAME[provider]);
  const msg = j.choices?.[0]?.message ?? {};
  const content: LlmResult["content"] = [];
  if (msg.content) content.push({ type: "text", text: String(msg.content), citations: null } as Anthropic.TextBlock);
  for (const c of msg.tool_calls ?? []) {
    let input: any = {};
    try {
      input = JSON.parse(c.function?.arguments || "{}");
    } catch {
      /* keep empty */
    }
    content.push({ type: "tool_use", id: c.id || `call_${rid()}`, name: c.function?.name, input } as Anthropic.ToolUseBlock);
  }
  const fin = j.choices?.[0]?.finish_reason;
  return { content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : fin === "length" ? "max_tokens" : "end_turn", usage: { input_tokens: j.usage?.prompt_tokens ?? 0, output_tokens: j.usage?.completion_tokens ?? 0 } } as const;
}

// ---------------- Gemini ----------------

const GTYPE: Record<string, string> = { string: "STRING", number: "NUMBER", integer: "INTEGER", boolean: "BOOLEAN", array: "ARRAY", object: "OBJECT" };
function gSchema(s: any): any {
  if (!s || typeof s !== "object") return { type: "STRING" };
  const o: any = { type: GTYPE[s.type] ?? "STRING" };
  if (s.description) o.description = String(s.description).slice(0, 500);
  if (Array.isArray(s.enum)) o.enum = s.enum.map(String);
  if (s.type === "array") o.items = gSchema(s.items);
  if (s.type === "object") {
    const props = Object.entries(s.properties ?? {});
    if (props.length) {
      o.properties = Object.fromEntries(props.map(([k, v]) => [k, gSchema(v)]));
      if (Array.isArray(s.required) && s.required.length) o.required = s.required.filter((r: string) => s.properties?.[r]);
    }
  }
  return o;
}

function toGemini(messages: Anthropic.MessageParam[]) {
  const names = new Map<string, string>(); // tool_use id -> function name
  const contents: any[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      contents.push({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] });
      continue;
    }
    const blocks = m.content as any[];
    const parts: any[] = [];
    for (const b of blocks) {
      if (b.type === "text") parts.push({ text: b.text });
      else if (b.type === "image") parts.push({ inlineData: { mimeType: b.source.media_type, data: b.source.data } });
      else if (b.type === "tool_use") {
        names.set(b.id, b.name);
        parts.push({ functionCall: { name: b.name, args: b.input ?? {} }, ...(b._sig ? { thoughtSignature: b._sig } : {}) });
      } else if (b.type === "tool_result") {
        parts.push({ functionResponse: { name: names.get(b.tool_use_id) ?? "tool", response: { result: toolText(b.content) || "(done)" } } });
        for (const im of toolImages(b.content)) parts.push({ inlineData: { mimeType: im.source.media_type, data: im.source.data } });
      }
    }
    if (parts.length) contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  return contents;
}

async function callGemini(key: string, model: string, p: LlmParams) {
  const body: any = {
    systemInstruction: { parts: [{ text: p.system }] },
    contents: toGemini(p.messages),
    generationConfig: { maxOutputTokens: p.maxTokens },
  };
  if (p.tools?.length) body.tools = [{ functionDeclarations: p.tools.map((t) => ({ name: t.name, description: (t.description ?? "").slice(0, 1000), ...(Object.keys((t.input_schema as any).properties ?? {}).length ? { parameters: gSchema(t.input_schema) } : {}) })) }];
  const j = await post(`${BASE.gemini}/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": key }, body, "Gemini");
  const cand = j.candidates?.[0];
  if (!cand) throw new Error(`Gemini returned no answer${j.promptFeedback?.blockReason ? ` (blocked: ${j.promptFeedback.blockReason})` : ""}`);
  const content: LlmResult["content"] = [];
  for (const part of cand.content?.parts ?? []) {
    if (part.thought) continue;
    if (part.text) content.push({ type: "text", text: String(part.text), citations: null } as Anthropic.TextBlock);
    if (part.functionCall) content.push({ type: "tool_use", id: `call_${rid()}`, name: part.functionCall.name, input: part.functionCall.args ?? {}, ...(part.thoughtSignature ? { _sig: part.thoughtSignature } : {}) } as Anthropic.ToolUseBlock);
  }
  return {
    content,
    stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : cand.finishReason === "MAX_TOKENS" ? "max_tokens" : "end_turn",
    usage: { input_tokens: j.usageMetadata?.promptTokenCount ?? 0, output_tokens: (j.usageMetadata?.candidatesTokenCount ?? 0) + (j.usageMetadata?.thoughtsTokenCount ?? 0) },
  } as const;
}

// ---------------- Claude ----------------

const clients = new Map<string, Anthropic>();
async function callClaude(key: string, model: string, p: LlmParams) {
  let c = clients.get(key);
  if (!c) clients.set(key, (c = new Anthropic({ apiKey: key })));
  const res = await c.messages.create({ model, max_tokens: p.maxTokens, system: p.system, messages: p.messages, ...(p.tools?.length ? { tools: p.tools } : {}) });
  return {
    content: res.content.filter((b): b is Anthropic.TextBlock | Anthropic.ToolUseBlock => b.type === "text" || b.type === "tool_use"),
    stop_reason: res.stop_reason === "tool_use" ? "tool_use" : res.stop_reason === "max_tokens" ? "max_tokens" : "end_turn",
    usage: { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens },
  } as const;
}

/** Problems that no retry can fix (empty balance, bad key). They stop the whole run at once instead of letting agents retry. */
export class FatalAiError extends Error {}

/** Seconds the provider asks us to wait (Gemini: "Please retry in 23.5s"), only when it is short. */
function retryDelay(message: string) {
  const s = Number(/retry in ([\d.]+)s/i.exec(message)?.[1] ?? 0);
  return s > 0 && s <= 65 ? s : 0;
}

/** Retired model -> the replacement named in the provider's own error ("no longer available … use models/x"). */
const replaced = new Map<string, string>();
function replacementFor(message: string) {
  if (!/no longer available|has been (shut ?down|retired|deprecated)|is not found for API version/i.test(message)) return "";
  return /use models\/([\w.-]*\w)/i.exec(message)?.[1] ?? "";
}

/** The provider is only overloaded for a moment: worth waiting for. Seconds between tries. */
const BUSY = /high demand|overloaded|service (is )?unavailable|temporarily unavailable|internal error encountered|\b(503|529)\b/i;
const BUSY_WAITS = [5, 15, 30, 60];
const SCALE = Number(process.env.AI_RETRY_SCALE ?? 1); // tests shorten the waits

function friendly(provider: Provider, e: unknown): Error {
  const raw = e instanceof Error ? e.message : String(e);
  const name = PROVIDER_NAME[provider];
  if (/no longer available|is not found for API version|model_not_found/i.test(raw))
    return new FatalAiError(`${name}: that model is not available for your account. Pick another one in Team setup → “Change AI for many agents”. (${raw.slice(0, 200)})`);
  if (BUSY.test(raw)) return new Error(`${name} is overloaded right now (their side, not your account). I tried several times. Press “Run again” in a few minutes.`);
  if (retryDelay(raw)) return new Error(`${name} is busy or rate-limited right now (${raw.slice(0, 220)}). Wait a minute and run again.`);
  if (/credit balance is too low|insufficient[_ ]quota|exceeded your current quota|billing|payment required|insufficient balance/i.test(raw))
    return new FatalAiError(`${name} has no credit left. Add credit in your ${name} account (Plans & Billing), then press "Run again". Work already saved is kept. Tip: give cheaper AIs (Gemini, DeepSeek, GPT-mini) to research, SEO and content roles in the AI models section to spend less.`);
  if (/invalid x-api-key|invalid api key|incorrect api key|api key not valid|authentication|unauthorized|permission_denied/i.test(raw))
    return new FatalAiError(`The ${name} API key was rejected. Check it in AI models (project sidebar → Setup) and press Test.`);
  if (/rate.?limit|429|overloaded|529|resource_exhausted|temporarily/i.test(raw)) return new Error(`${name} is busy or rate-limited right now (${raw.slice(0, 160)}). Wait a minute and run again.`);
  return e instanceof Error ? e : new Error(raw);
}

/** Calls the model an agent is set to use (e.g. "gemini:gemini-3.5-flash-lite"), whichever provider that is. */
export async function llmCreate(projectId: string, agent: { model: string | null }, p: LlmParams): Promise<LlmResult> {
  const { provider, model } = parseModel(agent.model);
  const ai = await getAi(projectId);
  const key = keyFor(ai, provider);
  if (!key) throw new Error(`No ${PROVIDER_NAME[provider]} API key. Add it in AI models (project sidebar → Setup).`);
  const cleanP: LlmParams = { ...p, maxTokens: provider === "deepseek" ? Math.min(p.maxTokens, 8000) : p.maxTokens, system: sanitizeStr(p.system), messages: sanitizeJson(p.messages) };
  let r;
  let use = replaced.get(`${provider}:${model}`) ?? model;
  for (let attempt = 1, busy = 0; ; attempt++) {
    try {
      r = provider === "anthropic" ? await callClaude(key, use, cleanP) : provider === "gemini" ? await callGemini(key, use, cleanP) : await callOpenAiLike(provider as "openai" | "deepseek", key, use, cleanP);
      break;
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      const next = replacementFor(message);
      if (next && next !== use && attempt < 8) {
        replaced.set(`${provider}:${model}`, next);
        use = next;
        continue;
      }
      const asked = retryDelay(message);
      const wait = asked ? asked + 1 : BUSY.test(message) ? (BUSY_WAITS[busy++] ?? 0) : 0;
      if (!wait || attempt >= 8) throw friendly(provider, e);
      await new Promise((done) => setTimeout(done, wait * 1000 * SCALE));
    }
  }
  const label = `${provider}:${use}`;
  return { ...r, cost: callCost(label, r.usage.input_tokens, r.usage.output_tokens), model: label };
}

/** Which providers an agent list needs, and which of them have no key yet (used to fail early with a clear message). */
export async function missingKeys(projectId: string, agents: { model: string | null; name: string }[]) {
  const ai = await getAi(projectId);
  const bad = new Map<Provider, string[]>();
  for (const a of agents) {
    const { provider } = parseModel(a.model);
    if (!keyFor(ai, provider)) bad.set(provider, [...(bad.get(provider) ?? []), a.name]);
  }
  return [...bad].map(([p, who]) => `${PROVIDER_NAME[p]} key is missing (used by ${who.slice(0, 3).join(", ")}${who.length > 3 ? "…" : ""})`);
}

