"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import ClientHandover from "./ClientHandover";

type Task = { id: string; title: string; details: string; priority: string; status: string; by: string; runId: string | null; kind: string; leadId: string | null; answer: string; createdAt: string };

const RANK: Record<string, number> = { HIGH: 0, NORMAL: 1, LOW: 2 };
const TONE: Record<string, string> = { HIGH: "bg-red-100 text-red-700", NORMAL: "bg-amber-100 text-amber-800", LOW: "bg-zinc-200 text-zinc-700" };

/** What the team could not do itself and left for a person. */
export default function HumanTasks({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const url = `/api/projects/${projectId}/tasks`;
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState("");
  const [handover, setHandover] = useState<string | null>(null); // "new" or a meeting task id

  const load = useCallback(() => {
    api<Task[]>(url).then(setTasks).catch((e) => setError(e.message));
  }, [url]);
  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  async function set(id: string, status: "OPEN" | "DONE") {
    setError("");
    try {
      await api(url, "PATCH", { id, status });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  async function sendPrice(e: React.FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    setError("");
    const answer = String(new FormData(e.currentTarget).get("answer") ?? "");
    try {
      const r = await api<{ state: string; error?: string }>(url, "PATCH", { id, answer });
      if (r.state === "failed") setError(`Price saved. The team could not start yet (${r.error}); it will try again by itself.`);
      load();
    } catch (x) {
      setError(x instanceof Error ? x.message : "Failed");
    }
  }

  const open = (tasks ?? []).filter((t) => t.status === "OPEN" || t.id === handover).sort((a, b) => (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1));
  const done = (tasks ?? []).filter((t) => t.status === "DONE" && t.id !== handover);

  const row = (t: Task) => (
    <li key={t.id} className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-start gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[t.priority] ?? TONE.NORMAL}`}>{t.priority.toLowerCase()}</span>
        <span className={`min-w-0 flex-1 basis-40 text-sm font-medium ${t.status === "DONE" ? "text-zinc-500 line-through" : ""}`}>{t.title}</span>
        {canEdit && (
          <button type="button" onClick={() => set(t.id, t.status === "DONE" ? "OPEN" : "DONE")} className={`rounded-md px-3 py-1.5 text-xs font-medium ${t.status === "DONE" ? "border border-line" : "bg-zinc-900 text-white"}`}>
            {t.status === "DONE" ? "Reopen" : "Mark done"}
          </button>
        )}
      </div>
      {t.details && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-zinc-500">{t.details}</p>}
      {t.kind === "PRICE" && t.answer && <p className="mt-2 whitespace-pre-wrap break-words text-sm">Your price: {t.answer}</p>}
      {canEdit && t.kind === "PRICE" && t.status === "OPEN" && (
        <form onSubmit={(e) => void sendPrice(e, t.id)} className="mt-2 space-y-2">
          <textarea name="answer" required minLength={2} maxLength={3000} rows={3} aria-label="Your price and notes" placeholder="Your price and what it includes, e.g. Speed optimisation 350 USD one time, 7 days" className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
          <button className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white">Send this price to the client</button>
        </form>
      )}
      {canEdit && t.kind === "MEETING" && (handover === t.id ? (
        <ClientHandover projectId={projectId} client={t.title.replace(/^Meeting with /, "")} leadId={t.leadId ?? undefined} taskId={t.id} onDone={load} onClose={() => setHandover(null)} />
      ) : t.status === "OPEN" && (
        <button type="button" onClick={() => setHandover(t.id)} className="mt-2 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white">Meeting done → give project to CEO</button>
      ))}
      <p className="mt-2 text-xs text-zinc-500">
        {t.by} · {new Date(t.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
        {t.runId && <> · <Link href={`/runs/${t.runId}`} className="text-accent underline">from this run</Link></>}
      </p>
    </li>
  );

  return (
    <section className="rounded-lg border border-line">
      <h2 className="text-lg">My tasks <span className="text-sm font-normal text-zinc-500">{open.length} open</span></h2>
      <p className="mb-3 text-sm text-zinc-500">Technical problems, missing access and decisions the team left for you or your developer. Mark them done; the team checks them next time.</p>
      {canEdit && (handover === "new" ? (
        <div className="mb-3"><ClientHandover projectId={projectId} onDone={load} onClose={() => setHandover(null)} /></div>
      ) : (
        <button type="button" onClick={() => setHandover("new")} className="mb-3 rounded-lg border border-line px-3 py-1.5 text-sm">+ Give a client project to the CEO</button>
      ))}
      {error && <p role="alert" className="mb-2 text-sm text-red-500">{error}</p>}
      {tasks && !open.length && <p className="text-sm text-zinc-500">Nothing is waiting for you.</p>}
      <ul className="space-y-2">{open.map(row)}</ul>
      {done.length > 0 && (
        <>
          <button type="button" onClick={() => setShowDone(!showDone)} className="mt-3 text-sm text-accent underline">{showDone ? "Hide" : "Show"} done ({done.length})</button>
          {showDone && <ul className="mt-2 space-y-2">{done.map(row)}</ul>}
        </>
      )}
    </section>
  );
}
