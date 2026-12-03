"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import ModelPicker, { PROVIDER_LIST, SHORT, split, type AiInfo, type Provider } from "./ModelPicker";

const input = "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900";

const BEST: Record<Provider, string> = {
  anthropic: "Best for leaders and developers: careful planning, reliable tool use and code.",
  openai: "Good all-rounder; also makes real images (ChatGPT image model).",
  deepseek: "Very cheap. Good for bulk writing and research. Text only (cannot see images).",
  gemini: "Cheap and fast with a free tier. Good for research, SEO and content; also makes images.",
};

export default function AiModels({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const [ai, setAi] = useState<AiInfo | null>(null);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    api<AiInfo>(`/api/projects/${projectId}/ai`).then(setAi).catch((e) => setError(e.message));
  }, [projectId]);
  useEffect(() => load(), [load]);

  async function patch(body: unknown, label: string) {
    setError("");
    try {
      await api(`/api/projects/${projectId}/ai`, "PATCH", body);
      setMsg((m) => ({ ...m, [label]: { ok: true, text: "Saved" } }));
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  async function test(p: Provider) {
    setBusy(p);
    setMsg((m) => ({ ...m, [p]: { ok: true, text: "Testing…" } }));
    try {
      const r = await api<{ ok: boolean; message: string }>(`/api/projects/${projectId}/ai/test`, "POST", { provider: p });
      setMsg((m) => ({ ...m, [p]: { ok: r.ok, text: r.message } }));
    } catch (e) {
      setMsg((m) => ({ ...m, [p]: { ok: false, text: e instanceof Error ? e.message : "Failed" } }));
    }
    setBusy("");
  }

  async function useForAll() {
    if (!ai) return;
    setBusy("all");
    try {
      const agents = await api<{ id: string }[]>(`/api/projects/${projectId}/agents`);
      const r = await api<{ changed: number }>(`/api/projects/${projectId}/agent-models`, "POST", { models: Object.fromEntries(agents.map((a) => [a.id, ai.defaultModel])) });
      setMsg((m) => ({ ...m, all: { ok: true, text: `Changed ${r.changed} agents to ${ai.defaultModel}.` } }));
      load();
    } catch (e) {
      setMsg((m) => ({ ...m, all: { ok: false, text: e instanceof Error ? e.message : "Failed" } }));
    }
    setBusy("");
  }

  if (!ai) return <p className="text-sm text-zinc-500">{error || "Loading…"}</p>;
  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-1 font-medium">AI providers</h2>
        <p className="mb-3 text-sm text-zinc-500">
          Every role can use a different AI. Put your API keys here (they are stored encrypted and shared by all projects in this workspace; no .env needed), then choose the AI for each person in Team. A good mix saves a lot: use a strong model for the CEO and developers, and a cheap one for research, SEO and content.
        </p>
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {PROVIDER_LIST.map((p) => {
            const st = ai.providers[p];
            return (
              <form
                key={p}
                className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget;
                  const v = (f.elements.namedItem("key") as HTMLInputElement).value.trim();
                  if (!v) return;
                  void patch({ keys: { [p]: v } }, p);
                  (f.elements.namedItem("key") as HTMLInputElement).value = "";
                }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{ai.names[p]}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] ${st.configured ? "bg-emerald-100 text-emerald-800" : "bg-zinc-200 text-zinc-600"}`}>{st.configured ? `key saved ${st.hint}` : "no key"}</span>
                  {ai.use?.[p] ? <span className="text-xs text-zinc-500">{ai.use[p]} agent{ai.use[p] > 1 ? "s" : ""} use it here</span> : null}
                </div>
                <p className="text-xs text-zinc-500">{BEST[p]}</p>
                {canManage && (
                  <>
                    <input name="key" type="password" autoComplete="off" placeholder={st.configured ? "Paste a new key to replace" : `Paste your ${SHORT[p]} API key`} className={input} />
                    <div className="flex flex-wrap items-center gap-2">
                      <button className={btn}>Save key</button>
                      <button type="button" disabled={!st.configured || busy === p} onClick={() => test(p)} className="rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-zinc-700">Test</button>
                      {st.configured && !st.fromEnv && <button type="button" onClick={() => patch({ keys: { [p]: null } }, p)} className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-600">Remove</button>}
                    </div>
                  </>
                )}
                <p className="text-[11px] text-zinc-400">Get a key: {ai.help[p]}</p>
                {msg[p] && <p className={`text-xs ${msg[p].ok ? "text-emerald-700" : "text-red-600"}`}>{msg[p].text}</p>}
              </form>
            );
          })}
        </div>
        {!canManage && <p className="mt-2 text-xs text-zinc-500">Only the Chairman (owner/admin) can change keys.</p>}
      </section>

      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-1 font-medium">Default AI for new agents</h2>
        <p className="mb-2 text-sm text-zinc-500">Used when you add a person or a team without choosing. Changing it does not change people already in the team; use the button below for that.</p>
        <ModelPicker value={ai.defaultModel} ai={ai} disabled={!canManage} onChange={(v) => patch({ defaultModel: v }, "default")} />
        {msg.default && <span className="ml-2 text-xs text-emerald-700">{msg.default.text}</span>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy === "all" || !ai.providers[split(ai.defaultModel).provider].configured} onClick={useForAll} className={btn}>
            Use this AI for all agents in this project
          </button>
          {msg.all && <span role="status" className={`text-xs ${msg.all.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.all.text}</span>}
        </div>
        <p className="mt-3 text-xs text-zinc-500">
          Tip: when you create a project or add a team there is a <b>Smart mix</b> option that gives cheap models to research, SEO, content and social roles, and your default to leaders and engineers.
          Model names change often; pick “Other model…” to type any id your provider offers. For agents, use models that support tools: <code>deepseek-chat</code> (not <code>deepseek-reasoner</code>).
        </p>
      </section>

      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-1 font-medium">AI image generation (real images)</h2>
        <p className="mb-3 text-sm text-zinc-500">
          Lets the Creative Studio create real pictures (product in a scene, lifestyle photos, illustrations) instead of only HTML/CSS layouts. It uses the OpenAI image model (the one behind ChatGPT) or Gemini. Exact text and logos are still added on top with the design tool, because AI images draw text badly. Each image costs roughly $0.04 and is added to the credit tracker.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            disabled={!canManage}
            value={ai.image?.provider ?? ""}
            onChange={(e) => patch({ image: e.target.value ? { provider: e.target.value, model: ai.image?.model } : null }, "image")}
            className={input + " max-w-xs"}
          >
            <option value="">Off (HTML/CSS designs only)</option>
            <option value="openai">OpenAI gpt-image-1{ai.providers.openai.configured ? "" : " (needs OpenAI key)"}</option>
            <option value="gemini">Gemini image{ai.providers.gemini.configured ? "" : " (needs Gemini key)"}</option>
          </select>
          {ai.image && (
            <input
              key={ai.image.provider}
              disabled={!canManage}
              defaultValue={ai.image.model ?? ""}
              placeholder={ai.image.provider === "openai" ? "model (default gpt-image-1)" : "model (default gemini-3.1-flash-image)"}
              onBlur={(e) => e.target.value !== (ai.image?.model ?? "") && patch({ image: { provider: ai.image!.provider, model: e.target.value.trim() || undefined } }, "image")}
              className={input + " max-w-xs"}
            />
          )}
          {msg.image && <span className="text-xs text-emerald-700">{msg.image.text}</span>}
        </div>
        <p className="mt-2 text-xs text-zinc-500">Video is still made with HTML/CSS animation (no AI video model yet).</p>
      </section>
    </div>
  );
}
