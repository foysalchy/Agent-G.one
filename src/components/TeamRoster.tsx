"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import Avatar from "./Avatar";
import type { Person } from "./ActivityTimeline";
import ModelPicker, { type AiInfo } from "./ModelPicker";

type Usage = { tokens: number; costUsd: number; tokens24h: number; costUsd24h: number };
const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const usd = (n: number) => (n < 0.01 && n > 0 ? "<$0.01" : `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}`);

export default function TeamRoster({ projectId, ai, people, canEdit, onFilter, onChanged }: { projectId: string; ai: AiInfo | null; people: (Person & { model?: string })[]; canEdit: boolean; onFilter: (id: string) => void; onChanged: () => void }) {
  const [usage, setUsage] = useState<Record<string, Usage>>({});
  const [working, setWorking] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<Record<string, Usage>>(`/api/projects/${projectId}/usage`).then(setUsage).catch(() => {});
    api<{ working: { agentId: string }[] }>(`/api/projects/${projectId}/activity?limit=1`).then((r) => setWorking(new Set(r.working.map((w) => w.agentId)))).catch(() => {});
  }, [projectId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [load]);

  async function rename(p: Person, value: string) {
    const v = value.trim();
    if (!v || v === p.persona) return;
    setError("");
    try {
      await api(`/api/agents/${p.id}`, "PATCH", { persona: v });
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  const total = Object.values(usage).reduce((a, u) => a + u.costUsd, 0);
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-medium">People &amp; credit used</h3>
        <span className="text-xs text-zinc-500">team total ~{usd(total)} (estimate)</span>
      </div>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {people.map((p) => {
          const u = usage[p.id];
          return (
            <li key={p.id} className="flex items-center gap-3 rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-800">
              <Avatar name={p.persona || p.name} size={36} working={working.has(p.id)} />
              <div className="min-w-0 flex-1">
                <input
                  defaultValue={p.persona}
                  key={p.persona}
                  disabled={!canEdit}
                  onBlur={(e) => rename(p, e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  aria-label={`Name of the ${p.role}`}
                  className="w-full rounded border border-transparent bg-transparent px-1 text-sm font-medium hover:border-zinc-300 focus:border-zinc-400"
                  title="Click to rename"
                />
                <div className="truncate px-1 text-xs text-zinc-500">{p.role}</div>
                {ai && (
                  <div className="px-1 pt-1">
                    <ModelPicker compact ai={ai} disabled={!canEdit} value={p.model || ai.defaultModel} onChange={(v) => api(`/api/agents/${p.id}`, "PATCH", { model: v }).then(onChanged).catch((e) => setError(e.message))} />
                  </div>
                )}
              </div>
              <div className="text-right text-xs">
                <div className="font-medium">{u ? usd(u.costUsd) : "$0.00"}</div>
                <div className="text-zinc-500">{u ? `${fmt(u.tokens)} tok` : "no usage"}</div>
                {u && u.tokens24h > 0 && <div className="text-zinc-400">24h {usd(u.costUsd24h)}</div>}
              </div>
              <button onClick={() => onFilter(p.id)} className="text-xs underline" title="Show this person's activity">activity</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
