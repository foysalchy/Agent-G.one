"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import Avatar from "./Avatar";

export type Person = { id: string; name: string; persona: string; role: string };
type Item = { id: string; at: string; kind: string; agentId: string | null; runId: string | null; text: string; detail?: string };
type Working = { agentId: string; runId: string; task: string; since: string };

const ICON: Record<string, string> = { CODE: "⌨", BROWSE: "🌐", SHOT: "🧪", EMAIL: "✉", MEETING: "👥", APPROVAL: "🛡", CRITICAL: "⚠", ERROR: "✖", DELEGATE: "➜", REPORT: "📋", DONE: "✔", START: "▶", TOOL: "•", THINK: "💬" };

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
};

export const label = (p?: Person) => (p ? `${p.persona || p.name} · ${p.role}` : "System");

export default function ActivityTimeline({ projectId, people, filter, onFilter }: { projectId: string; people: Person[]; filter: string | null; onFilter: (id: string | null) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [working, setWorking] = useState<Working[]>([]);
  const [thoughts, setThoughts] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(() => {
    const qs = new URLSearchParams({ limit: "150", ...(filter ? { agentId: filter } : {}), ...(thoughts ? { thoughts: "1" } : {}) });
    api<{ items: Item[]; working: Working[] }>(`/api/projects/${projectId}/activity?${qs}`)
      .then((r) => { setItems(r.items); setWorking(r.working); setLoaded(true); })
      .catch(() => {});
  }, [projectId, filter, thoughts]);

  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  const who = (id: string | null) => people.find((p) => p.id === id);
  const groups: { day: string; rows: Item[] }[] = [];
  for (const it of items) {
    const d = dayLabel(it.at);
    const g = groups.at(-1);
    if (g && g.day === d) g.rows.push(it);
    else groups.push({ day: d, rows: [it] });
  }
  const workingIds = new Set(working.map((w) => w.agentId));
  const f = who(filter);

  return (
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">Company activity</h2>
        <label className="flex items-center gap-1 text-xs text-zinc-500">
          <input type="checkbox" checked={thoughts} onChange={(e) => setThoughts(e.target.checked)} /> include what they say while working
        </label>
      </div>

      <div className="mb-4 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900">
        <div className="mb-2 text-xs font-medium text-zinc-500">{working.length ? `${working.length} working right now` : "Nobody is working right now"}</div>
        {working.length > 0 && (
          <ul className="space-y-2">
            {working.map((w) => {
              const p = who(w.agentId);
              return (
                <li key={w.runId + w.agentId} className="flex items-start gap-2 text-sm">
                  <Avatar name={p?.persona || p?.name || "?"} size={26} working />
                  <div className="min-w-0 flex-1">
                    <button onClick={() => onFilter(w.agentId)} className="font-medium underline-offset-2 hover:underline">{label(p)}</button>
                    <div className="line-clamp-2 text-xs text-zinc-500">{w.task}</div>
                  </div>
                  <Link href={`/runs/${w.runId}`} className="shrink-0 text-xs underline">watch</Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="no-scrollbar mb-4 flex gap-1.5 overflow-x-auto pb-1 [&>button]:shrink-0">
        <button onClick={() => onFilter(null)} className={`rounded-full border px-3 py-1 text-xs ${!filter ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300"}`}>Everyone</button>
        {people.map((p) => (
          <button key={p.id} onClick={() => onFilter(filter === p.id ? null : p.id)} className={`flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-3 text-xs ${filter === p.id ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300"}`}>
            <Avatar name={p.persona || p.name} size={20} working={workingIds.has(p.id)} />
            {p.persona || p.name}
          </button>
        ))}
      </div>
      {f && <p className="mb-2 text-xs text-zinc-500">Showing only {label(f)}.</p>}

      {!loaded ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-zinc-500">Nothing has happened yet. Start a run or a chat and activity will appear here.</p>
      ) : (
        <div>
          {groups.map((g) => (
            <div key={g.day} className="mb-3">
              <div className="mb-2 text-sm text-zinc-500">{g.day}</div>
              <ul className="relative ml-1.5 border-l border-zinc-300 pl-5 dark:border-zinc-700">
                {g.rows.map((it) => {
                  const p = who(it.agentId);
                  const hasMore = !!it.detail;
                  return (
                    <li key={it.id} className="relative pb-3">
                      <span className="absolute -left-[27px] top-1 h-2.5 w-2.5 rounded-full bg-zinc-800 ring-4 ring-[var(--background)] dark:bg-zinc-200" />
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1 text-sm">
                          <span className="mr-1" aria-hidden>{ICON[it.kind] ?? "•"}</span>
                          {it.agentId ? (
                            <button onClick={() => onFilter(it.agentId)} className="font-medium hover:underline">{p?.persona || p?.name || "Someone"}</button>
                          ) : (
                            <span className="font-medium">System</span>
                          )}
                          {p && <span className="text-xs text-zinc-500"> ({p.role})</span>} <span className="text-zinc-700 dark:text-zinc-300">{it.text}</span>
                          {hasMore && (
                            <button onClick={() => setOpen(open === it.id ? null : it.id)} className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] dark:bg-zinc-800">{open === it.id ? "Hide" : "View"}</button>
                          )}
                          {it.runId && !hasMore && <Link href={`/runs/${it.runId}`} className="ml-2 text-[11px] text-zinc-400 underline">run</Link>}
                          {open === it.id && it.detail && <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-100 p-2 text-xs dark:bg-zinc-800">{it.detail}</pre>}
                        </div>
                        <span className="shrink-0 text-xs text-zinc-400">{new Date(it.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
