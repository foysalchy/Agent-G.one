"use client";

import { useEffect, useState } from "react";
import type { AgentLite, AgentStatus } from "./OrgChart";
import { withBase } from "@/lib/basePath";

export type Ev = { id: string; agentId: string | null; type: string; content: string; createdAt: string };

type Screen =
  | { kind: "code"; id: string; at: string; path: string; content: string }
  | { kind: "shot"; id: string; at: string; page: string; file: string; errors: string[] }
  | { kind: "browse"; id: string; at: string; url: string; title: string; text: string; search: boolean };

function parse(e: Ev): Screen | null {
  try {
    const j = JSON.parse(e.content);
    if (e.type === "CODE") return { kind: "code", id: e.id, at: e.createdAt, path: j.path, content: j.content };
    if (e.type === "SHOT") return { kind: "shot", id: e.id, at: e.createdAt, page: j.page, file: j.file, errors: j.errors ?? [] };
    if (e.type === "BROWSE") return { kind: "browse", id: e.id, at: e.createdAt, url: j.url, title: j.title, text: j.text, search: j.kind === "search" };
  } catch {}
  return null;
}

/** Types out the newest code so the viewer sees it being written. */
function Typed({ text, animate }: { text: string; animate: boolean }) {
  const [n, setN] = useState(animate ? 0 : text.length);
  useEffect(() => {
    if (!animate) return;
    const step = Math.max(8, Math.ceil(text.length / 80));
    const t = setInterval(() => setN((c) => (c >= text.length ? (clearInterval(t), c) : c + step)), 25);
    return () => clearInterval(t);
  }, [text, animate]);
  return <>{text.slice(0, n)}{n < text.length && <span className="animate-pulse">▌</span>}</>;
}

function Window({ screen, big, live, runId }: { screen: Screen | undefined; big?: boolean; live: boolean; runId: string }) {
  const h = big ? "h-[60vh]" : "h-44";
  if (!screen) return <div className={`${h} flex items-center justify-center rounded-md bg-zinc-100 text-xs text-zinc-400 dark:bg-zinc-900`}>No screen activity yet</div>;
  if (screen.kind === "shot")
    return (
      <div data-paper className={`${h} flex flex-col overflow-hidden rounded-md border border-zinc-300 bg-white text-zinc-900 dark:border-zinc-600`}>
        <div className="flex items-center gap-2 border-b border-zinc-300 bg-zinc-100 px-2 py-1 text-[11px]">
          <span>🧪</span> <span className="truncate">{screen.page}</span>
          <span className={`ml-auto rounded px-1.5 ${screen.errors.length ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}>{screen.errors.length ? `${screen.errors.length} errors` : "clean"}</span>
        </div>
        <div className="flex-1 overflow-auto">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={withBase(`/api/runs/${runId}/shot?name=${encodeURIComponent(screen.file)}`)} alt="Browser screenshot" className="w-full" />
          {big && screen.errors.length > 0 && <ul className="space-y-1 p-2 text-[11px] text-red-700">{screen.errors.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        </div>
      </div>
    );
  if (screen.kind === "code")
    return (
      <div className={`${h} flex flex-col overflow-hidden rounded-md border border-zinc-700 bg-zinc-950 text-zinc-100`}>
        <div className="flex items-center gap-2 border-b border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px]">
          <span className="text-emerald-400">●</span> {screen.path}
        </div>
        <pre className="flex-1 overflow-auto whitespace-pre-wrap break-all p-2 font-mono text-[11px] leading-snug">
          <Typed key={screen.id} text={screen.content} animate={live && !!big} />
        </pre>
      </div>
    );
  return (
    <div data-paper className={`${h} flex flex-col overflow-hidden rounded-md border border-zinc-300 bg-white text-zinc-900 dark:border-zinc-600`}>
      <div className="flex items-center gap-2 border-b border-zinc-300 bg-zinc-100 px-2 py-1 text-[11px]">
        <span className="text-zinc-400">{screen.search ? "🔍" : "🌐"}</span>
        <span data-paper className="truncate rounded bg-white px-2 py-0.5 text-zinc-700">{screen.url}</span>
      </div>
      <div className="flex-1 overflow-auto p-2 text-[11px] leading-snug">
        <div className="mb-1 font-semibold">{screen.title}</div>
        <div className="whitespace-pre-wrap break-words text-zinc-700">{screen.text}</div>
      </div>
    </div>
  );
}

export default function ScreenShare({ runId, agents, events, status, live }: { runId: string; agents: AgentLite[]; events: Ev[]; status: Record<string, AgentStatus>; live: boolean }) {
  const [focus, setFocus] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);

  const screens = new Map<string, Screen[]>();
  const lastNote = new Map<string, string>();
  for (const e of events) {
    if (!e.agentId) continue;
    const s = parse(e);
    if (s) screens.set(e.agentId, [...(screens.get(e.agentId) ?? []), s]);
    else if (e.type === "THINK" || e.type === "DELEGATE") lastNote.set(e.agentId, e.content);
  }

  const focused = agents.find((a) => a.id === focus);
  const history = focus ? screens.get(focus) ?? [] : [];
  const current = history.find((s) => s.id === pick) ?? history.at(-1);

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {agents.map((a) => {
          const list = screens.get(a.id) ?? [];
          const st = status[a.id] ?? "idle";
          return (
            <button key={a.id} onClick={() => { setFocus(a.id); setPick(null); }} className={`rounded-lg border p-2 text-left ${focus === a.id ? "border-blue-500" : "border-zinc-200 dark:border-zinc-800"}`}>
              <div className="mb-1 flex items-center gap-2 text-sm">
                <span className={`h-2 w-2 rounded-full ${st === "working" ? "animate-pulse bg-emerald-500" : st === "done" ? "bg-zinc-400" : "bg-zinc-300"}`} />
                <span className="font-medium">{a.name}</span>
                <span className="text-xs text-zinc-500">{a.role}</span>
                <span className="ml-auto text-[10px] text-zinc-500">{list.length} screens</span>
              </div>
              <Window runId={runId} screen={list.at(-1)} live={live} />
              <p className="mt-1 line-clamp-2 text-xs text-zinc-500">{lastNote.get(a.id) ?? (st === "idle" ? "Idle" : "…")}</p>
            </button>
          );
        })}
      </div>

      {focused && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/60 p-4" onClick={() => setFocus(null)}>
          <div data-paper className="max-h-[92vh] w-full max-w-4xl overflow-auto rounded-lg bg-white p-4 dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex justify-between text-sm font-medium">
              <span>{focused.name} — {focused.role} <span className="font-normal text-zinc-500">({status[focused.id] ?? "idle"})</span></span>
              <button onClick={() => setFocus(null)}>Close</button>
            </div>
            <Window runId={runId} screen={current} big live={live && current === history.at(-1)} />
            {history.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-1 text-xs">
                {history.map((s, i) => (
                  <button key={s.id} onClick={() => setPick(s.id)} className={`rounded border px-2 py-0.5 ${s.id === current?.id ? "border-blue-500" : "border-zinc-300 dark:border-zinc-700"}`}>
                    {i + 1}. {s.kind === "code" ? s.path : s.kind === "shot" ? `test ${s.page}` : s.search ? s.title : new URL(s.url).hostname}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
