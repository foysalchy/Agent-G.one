"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client";
import OrgChart, { type AgentLite, type AgentStatus } from "./OrgChart";
import { PendingApprovals } from "./ProjectSettings";
import ScreenShare from "./ScreenShare";
import TeamChat from "./TeamChat";
import { withBase } from "@/lib/basePath";

function safe(s: string): { path?: string; url?: string; page?: string } | null {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

type Ev = { id: string; agentId: string | null; type: string; content: string; createdAt: string };
type RunInfo = { goal: string; status: string; result: string | null; tokensIn: number; tokensOut: number };
type Loaded = { run: RunInfo; agents: AgentLite[]; events: Ev[]; files: string[] };

const BADGE: Record<string, string> = {
  START: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  THINK: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  DELEGATE: "bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300",
  TOOL: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  REPORT: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  DONE: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  ERROR: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  MEETING: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  APPROVAL: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  SHOT: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  CODE: "bg-zinc-900 text-emerald-300",
  BROWSE: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  CRITICAL: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

export default function RunView({ runId, projectId, canEdit, canManage }: { runId: string; projectId: string; canEdit: boolean; canManage: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<Loaded | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [run, setRun] = useState<RunInfo | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [file, setFile] = useState<{ path: string; content: string } | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<"org" | "screens">("org");

  useEffect(() => {
    let es: EventSource | undefined;
    let stop = false;
    api<Loaded>(`/api/runs/${runId}`)
      .then((d) => {
        if (stop) return;
        setData(d);
        setEvents(d.events);
        setRun(d.run);
        setFiles(d.files);
        if (d.run.status !== "RUNNING") return;
        es = new EventSource(withBase(`/api/runs/${runId}/stream`));
        es.addEventListener("event", (m) => {
          const e = JSON.parse((m as MessageEvent).data) as Ev;
          setEvents((cur) => (cur.some((x) => x.id === e.id) ? cur : [...cur, e]));
          if (e.type === "TOOL" || e.type === "CODE") api<Loaded>(`/api/runs/${runId}`).then((x) => !stop && setFiles(x.files)).catch(() => {});
        });
        es.addEventListener("run", (m) => {
          const r = JSON.parse((m as MessageEvent).data) as Partial<RunInfo>;
          setRun((cur) => (cur ? { ...cur, ...r } : cur));
        });
        es.addEventListener("end", () => {
          es?.close();
          api<Loaded>(`/api/runs/${runId}`).then((x) => { if (!stop) { setRun(x.run); setFiles(x.files); } }).catch(() => {});
        });
      })
      .catch((e) => setError(e.message));
    return () => {
      stop = true;
      es?.close();
    };
  }, [runId]);

  const agents = data?.agents ?? [];
  const nameOf = (id: string | null) => agents.find((a) => a.id === id)?.name ?? "System";

  // An agent is "working" after START until its DONE; "done" after DONE.
  const status = useMemo(() => {
    const s: Record<string, AgentStatus> = {};
    for (const e of events) {
      if (!e.agentId) continue;
      if (e.type === "START") s[e.agentId] = "working";
      if (e.type === "DONE") s[e.agentId] = "done";
    }
    if (run && run.status !== "RUNNING") for (const k of Object.keys(s)) if (s[k] === "working") s[k] = "done";
    return s;
  }, [events, run]);

  const shown = selected ? events.filter((e) => e.agentId === selected) : events;

  async function openFile(path: string) {
    try {
      setFile(await api<{ path: string; content: string }>(`/api/runs/${runId}/files?path=${encodeURIComponent(path)}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  const running = run?.status === "RUNNING";

  return (
    <main className="w-full px-6 py-8">
      <Link href={`/projects/${projectId}`} className="text-sm text-zinc-500 underline">← Project</Link>
      {error && <p className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      {!data || !run ? (
        <p className="mt-6 text-sm text-zinc-500">Loading…</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold">{run.goal}</h1>
              <p className="text-sm text-zinc-500">
                {run.status.toLowerCase()} · {(run.tokensIn + run.tokensOut).toLocaleString()} tokens
              </p>
            </div>
            {running && canEdit && (
              <button onClick={() => api(`/api/runs/${runId}/cancel`, "POST").catch((e) => setError(e.message))} className="rounded-md border border-red-400 px-3 py-1.5 text-sm text-red-600">
                Cancel run
              </button>
            )}
          </div>

          <PendingApprovals projectId={projectId} runId={runId} canManage={canManage} />

          <section className="mt-6 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <div className="mb-3 flex items-center gap-3">
              <h2 className="font-medium">Live team view</h2>
              {(["org", "screens"] as const).map((v) => (
                <button key={v} onClick={() => setView(v)} className={`rounded-full border px-3 py-0.5 text-xs ${view === v ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900" : "border-zinc-300 dark:border-zinc-700"}`}>
                  {v === "org" ? "Org chart" : "Screen share"}
                </button>
              ))}
              {view === "org" && <span className="text-xs text-zinc-500">(click an agent to filter its activity)</span>}
            </div>
            {view === "org" ? (
              <OrgChart agents={agents} status={status} selected={selected} onSelect={(id) => setSelected((c) => (c === id ? null : id))} />
            ) : (
              <ScreenShare runId={runId} agents={agents} events={events} status={status} live={running} />
            )}
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_420px]">
            <div className="grid gap-6 md:grid-cols-[1fr_240px]">
              <section>
              <h2 className="mb-3 font-medium">Activity {selected && <button onClick={() => setSelected(null)} className="ml-2 text-xs underline">show all</button>}</h2>
              <ul className="space-y-2">
                {shown.length === 0 && <li className="text-sm text-zinc-500">Waiting for activity…</li>}
                {shown.map((e) => (
                  <li key={e.id} className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
                    <div className="mb-1 flex items-center gap-2">
                      <span className="font-medium">{nameOf(e.agentId)}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${BADGE[e.type] ?? BADGE.THINK}`}>{e.type}</span>
                      <span className="ml-auto text-xs text-zinc-400">{new Date(e.createdAt).toLocaleTimeString()}</span>
                    </div>
                    {e.type === "MEETING" ? (
                      <div>
                        Meeting called: {e.content.split("::")[1]}{" "}
                        <Link href={`/meetings/${e.content.split("::")[0]}`} className="font-medium underline">Open / join meeting</Link>
                      </div>
                    ) : e.type === "CODE" || e.type === "BROWSE" || e.type === "SHOT" ? (
                      <div className="text-zinc-700 dark:text-zinc-300">
                        {e.type === "CODE" ? `Writing ${safe(e.content)?.path}` : e.type === "SHOT" ? `Browser test of ${safe(e.content)?.page}` : `Browsing ${safe(e.content)?.url}`}{" "}
                        <button onClick={() => { setSelected(null); setView("screens"); }} className="text-xs underline">view screen</button>
                      </div>
                    ) : (
                      <div className="whitespace-pre-wrap break-words text-zinc-700 dark:text-zinc-300">
                        {e.content.length > 1200 ? e.content.slice(0, 1200) + "…" : e.content}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {run.result && !running && (
                <div className={`mt-4 rounded-lg border p-4 ${run.status === "FAILED" ? "border-red-500 bg-red-50 dark:bg-red-950/30" : "border-emerald-500"}`}>
                  <h3 className="mb-1 font-medium">{run.status === "FAILED" ? "The run stopped because of an error" : "Final report"}</h3>
                  <div className="whitespace-pre-wrap text-sm">{run.result}</div>
                  {run.status === "FAILED" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-zinc-600 dark:text-zinc-400">Work already saved in the project folder is kept.</span>
                      {canEdit && <button onClick={() => api<{ id: string }>(`/api/projects/${projectId}/runs`, "POST", { goal: run.goal }).then((r) => router.push(`/runs/${r.id}`)).catch((e) => setError(e.message))} className="rounded-md border border-zinc-400 px-3 py-1">Run again</button>}
                    </div>
                  )}
                </div>
              )}
            </section>

            <aside>
              <div className="mb-3 flex items-center justify-between"><h2 className="font-medium">Project files</h2><a href={withBase(`/api/projects/${projectId}/download`)} className="rounded-md border border-zinc-300 px-2 py-0.5 text-xs">Download .zip</a></div>
              {files.length === 0 ? (
                <p className="text-sm text-zinc-500">No files yet.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {files.map((f) => (
                    <li key={f}>
                      <button onClick={() => openFile(f)} className="break-all text-left underline">{f}</button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
            </div>

            <section className="lg:sticky lg:top-4 lg:self-start">
              <h2 className="mb-3 font-medium">Team Chat (Review &amp; Command CEO)</h2>
              <TeamChat projectId={projectId} canEdit={canEdit} compact />
            </section>
          </div>

          {file && (
            <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/50 p-4" onClick={() => setFile(null)}>
              <div className="max-h-[80vh] w-full max-w-3xl overflow-auto rounded-lg bg-white p-4 dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
                <div className="mb-2 flex justify-between text-sm font-medium">
                  {file.path}
                  <button onClick={() => setFile(null)}>Close</button>
                </div>
                <pre className="whitespace-pre-wrap break-words text-xs">{file.content}</pre>
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
