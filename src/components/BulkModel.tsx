"use client";

import { useState } from "react";
import { api } from "@/lib/client";
import ModelPicker, { SHORT, split, suggestFor, type AiInfo } from "./ModelPicker";

type Member = { id: string; name: string; persona: string; role: string; parentId: string | null; model?: string };

const LIGHT = /research|seo|content|writer|copy|social|email|marketer|analyst|assistant|inbox|files|auditor|proposal/i;
const select = "rounded-lg border border-line px-3 py-2 text-sm";

/** Change the AI of many agents at once: everyone, one department, or one kind of work. */
export default function BulkModel({ projectId, people, ai, onChanged }: { projectId: string; people: Member[]; ai: AiInfo; onChanged: () => void }) {
  const [who, setWho] = useState("all");
  const [model, setModel] = useState(ai.defaultModel);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // a manager and everyone below them
  const team = (rootId: string) => {
    const ids = new Set([rootId]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of people) if (p.parentId && ids.has(p.parentId) && !ids.has(p.id)) { ids.add(p.id); grew = true; }
    }
    return people.filter((p) => ids.has(p.id));
  };
  const heads = people.filter((p) => p.parentId && people.some((x) => x.parentId === p.id));
  const chosen = who === "all" ? people : who === "light" ? people.filter((p) => LIGHT.test(p.role)) : who === "heavy" ? people.filter((p) => !LIGHT.test(p.role)) : team(who);

  const provider = split(model).provider;
  const hasKey = ai.providers[provider].configured;
  const cheap = (["gemini", "deepseek", "openai"] as const).some((p) => ai.providers[p].configured);
  const now = Object.entries(people.reduce<Record<string, number>>((m, p) => { const k = p.model || ai.defaultModel; m[k] = (m[k] ?? 0) + 1; return m; }, {}));

  async function apply(models: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ changed: number }>(`/api/projects/${projectId}/agent-models`, "POST", { models });
      setMsg({ ok: true, text: `Changed ${r.changed} agent${r.changed === 1 ? "" : "s"}. The next task uses the new AI.` });
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" });
    }
    setBusy(false);
  }

  return (
    <section className="rounded-lg border border-line">
      <h2 className="font-medium">Change AI for many agents</h2>
      <p className="mt-1 text-xs text-zinc-500">Now: {now.map(([m, n]) => `${n} on ${SHORT[split(m).provider]} ${split(m).model}`).join(" · ")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Which agents" className={select}>
          <option value="all">Everyone ({people.length})</option>
          <option value="light">Research, SEO, writing and sales support ({people.filter((p) => LIGHT.test(p.role)).length})</option>
          <option value="heavy">Leaders, developers and the rest ({people.filter((p) => !LIGHT.test(p.role)).length})</option>
          {heads.map((h) => (
            <option key={h.id} value={h.id}>{h.persona || h.name}’s team: {h.name} ({team(h.id).length})</option>
          ))}
        </select>
        <ModelPicker ai={ai} value={model} onChange={setModel} />
        <button type="button" disabled={busy || !hasKey || !chosen.length} onClick={() => apply(Object.fromEntries(chosen.map((p) => [p.id, model])))} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Changing…" : `Apply to ${chosen.length}`}
        </button>
      </div>
      {!hasKey && <p className="mt-2 text-xs text-amber-600">Add a {SHORT[provider]} key in Settings → AI models first.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <button type="button" disabled={busy || !cheap} onClick={() => apply(Object.fromEntries(people.map((p) => [p.id, suggestFor(p.role, ai)])))} className="rounded-lg border border-line px-3 py-1.5 text-sm disabled:opacity-50">Save money (smart mix)</button>
        <span className="text-xs text-zinc-500">{cheap ? "Cheaper AI for research, SEO and writing; the default AI for leaders and developers." : "Needs a Gemini, DeepSeek or OpenAI key."}</span>
      </div>
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-emerald-600" : "text-red-500"}`}>{msg.text}</p>}
    </section>
  );
}
