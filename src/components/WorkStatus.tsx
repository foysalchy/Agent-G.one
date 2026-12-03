"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

type Status = {
  running: { id: string; goal: string; since: string; step: { who: string; text: string; at: string } | null } | null;
  last: { id: string; goal: string; status: string; reason: string; at: string } | null;
  next: { name: string; nextRunAt: string } | null;
  fix: { from: string; ids: string[]; to: string; toName: string } | null;
};

const when = (d: string) => new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const ago = (d: string, now: number) => {
  const s = Math.max(0, Math.round((now - new Date(d).getTime()) / 1000));
  return s < 60 ? `${s} sec` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
};

/** One box that always answers: is the team working, what is it doing, and if not, why. */
export default function WorkStatus({ projectId, canEdit, onChanged, className = "" }: { projectId: string; canEdit: boolean; onChanged: () => void; className?: string }) {
  const [s, setS] = useState<(Status & { now: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<Status>(`/api/projects/${projectId}/status`).then((r) => setS({ ...r, now: Date.now() })).catch(() => {});
  }, [projectId]);
  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  if (!s) return null;
  const { running, last, next, fix, now } = s;
  const failed = !running && last?.status === "FAILED";

  async function move() {
    if (!fix) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/projects/${projectId}/agent-models`, "POST", { models: Object.fromEntries(fix.ids.map((a) => [a, fix.to])) });
      onChanged();
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
    setBusy(false);
  }

  const dot = running ? "animate-pulse bg-emerald-500" : failed ? "bg-red-500" : "bg-zinc-400";
  const title = running ? `Team is working now · ${ago(running.since, now)}` : failed ? "Not working: the last task failed" : "Not working right now";

  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-line px-4 py-3 text-sm ${className}`}>
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex items-center gap-2 font-semibold">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
          {title}
        </p>
        {running && (
          <p className="mt-0.5 truncate text-xs text-zinc-500">
            {running.step ? `${running.step.who}: ${running.step.text} (${ago(running.step.at, now)} ago)` : running.goal}
          </p>
        )}
        {failed && last && <p className="mt-0.5 text-xs text-zinc-500">{when(last.at)} — {last.reason || last.goal}</p>}
        {failed && fix && !fix.ids.length && <p className="mt-0.5 text-xs text-emerald-600">No agent uses {fix.from} now. Open the task and press “Run again”.</p>}
        {!running && !failed && <p className="mt-0.5 text-xs text-zinc-500">{last ? `Last task finished ${when(last.at)}.` : "No task has run yet."}</p>}
        {!running && next && <p className="mt-0.5 text-xs text-zinc-500">Next automatic task: {next.name.replace(/^(Autopilot|Once): /, "")} — {when(next.nextRunAt)}</p>}
        {error && <p className="mt-0.5 text-xs text-red-500">{error}</p>}
      </div>
      {failed && canEdit && fix && fix.ids.length > 0 && (
        <button type="button" onClick={move} disabled={busy} className="rounded-md bg-zinc-900 px-3 py-2 text-xs font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">
          {busy ? "Changing…" : `Move ${fix.ids.length} agent${fix.ids.length > 1 ? "s" : ""} to ${fix.toName}`}
        </button>
      )}
      {(running || last) && <Link href={`/runs/${(running ?? last)!.id}`} className="text-xs font-medium text-accent hover:underline">{running ? "Watch live →" : "Open task →"}</Link>}
    </div>
  );
}
