"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { withBase } from "@/lib/basePath";

type Report = { folder: string; date: string; clicks: number | null; clicksPerDay: number | null; impressions: number | null };
type Info = { history: Report[]; target: number; queued: boolean; lastRun: { id: string; status: string; result: string | null } | null };
type Cycle = { state: "started"; runId: string } | { state: "queued" } | { state: "failed"; error: string };

/** The one weekly job for the Chairman: drop the Search Console export, the CEO starts working on it. */
export default function SearchConsoleUpload({ projectId, canEdit, onStarted, onTasks }: { projectId: string; canEdit: boolean; onStarted: () => void; onTasks: () => void }) {
  const url = `/api/projects/${projectId}/search-console-upload`;
  const [info, setInfo] = useState<Info | null>(null);
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const load = useCallback(() => {
    api<Info>(url).then(setInfo).catch((e) => setError(e.message));
  }, [url]);
  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  async function send(form: FormData) {
    setBusy(true);
    setError("");
    setCycle(null);
    try {
      const res = await fetch(withBase(url), { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Upload failed (${res.status})`);
      setCycle(data.cycle as Cycle);
      load();
      onStarted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    }
    setBusy(false);
  }

  function upload(list: FileList | null) {
    if (!list?.length || busy || !canEdit) return;
    const form = new FormData();
    for (const f of Array.from(list)) form.append("file", f);
    void send(form);
  }

  function again() {
    const form = new FormData();
    form.append("again", "1");
    void send(form);
  }

  async function saveTarget(value: number) {
    if (!info || value === info.target) return;
    try {
      await api(url, "PATCH", { target: value });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  const run = info?.lastRun;
  const failed = cycle?.state === "failed" ? cycle.error : run?.status === "FAILED" ? (run.result ?? "The run failed") : "";

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-line">
        <h2 className="text-lg">Weekly report</h2>
        <p className="mt-1 text-sm text-zinc-500">Drop your Search Console export once a week. The CEO starts the team on it by itself (this uses AI credit). Anything only a person can fix lands in <button type="button" onClick={onTasks} className="text-accent underline">My tasks</button>.</p>

        {canEdit && (
          <label
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}
            className={`mt-4 flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed px-4 py-10 text-center text-sm focus-within:border-accent ${over ? "border-accent bg-accent/10" : "border-line"}`}
          >
            <span className="font-medium">{busy ? "Working…" : "Drop the Search Console zip here"}</span>
            <span className="text-xs text-zinc-500">Search Console → Performance → Export → Download CSV. No need to unzip.</span>
            <input type="file" accept=".zip,.csv" multiple disabled={busy} className="sr-only" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
          </label>
        )}

        {error && <p role="alert" className="mt-3 break-words text-sm text-red-500">{error}</p>}
        {cycle?.state === "queued" || info?.queued ? <p role="status" className="mt-3 text-sm text-amber-600">Saved. The team is busy and will start on this report as soon as it is free.</p> : null}
        {!info?.queued && !failed && run && (
          <p role="status" className="mt-3 text-sm">
            {run.status === "RUNNING" ? "The CEO and team are working on your report. " : run.status === "COMPLETED" ? "The last report has been worked through. " : "The last run was stopped. "}
            <Link href={`/runs/${run.id}`} className="text-accent underline">{run.status === "RUNNING" ? "Watch them" : "See the result"}</Link>
          </p>
        )}
        {failed && !info?.queued && (
          <p role="alert" className="mt-3 break-words text-sm text-red-500">The report is saved, but the team could not finish: {failed.slice(0, 300)}</p>
        )}
        {canEdit && !!info?.history.length && !info.queued && run?.status !== "RUNNING" && (
          <button type="button" onClick={again} disabled={busy} className="mt-3 rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">Run the team on the latest report again</button>
        )}
      </section>

      {info && (
        <section className="rounded-lg border border-line">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base">Progress</h2>
            <label className="flex items-center gap-2 text-sm text-zinc-500">
              Target
              <input key={info.target} type="number" min={0} max={10000000} defaultValue={info.target || ""} placeholder="1000" disabled={!canEdit} onBlur={(e) => void saveTarget(Math.max(0, Math.round(Number(e.target.value) || 0)))} className="w-28 rounded-lg border border-line px-3 py-1.5 text-sm" />
              Google clicks a day
            </label>
          </div>
          {info.history.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-zinc-500">
                  <tr><th className="py-1 pr-4 font-medium">Uploaded</th><th className="py-1 pr-4 font-medium">Clicks</th><th className="py-1 pr-4 font-medium">Impressions</th><th className="py-1 pr-4 font-medium">Clicks a day</th><th className="py-1 font-medium">Of target</th></tr>
                </thead>
                <tbody>
                  {info.history.map((r) => (
                    <tr key={r.folder} className="border-t border-line">
                      <td className="py-1.5 pr-4">{r.date}</td>
                      <td className="py-1.5 pr-4 tabular-nums">{r.clicks ?? "–"}</td>
                      <td className="py-1.5 pr-4 tabular-nums">{r.impressions ?? "–"}</td>
                      <td className="py-1.5 pr-4 tabular-nums">{r.clicksPerDay ?? "–"}</td>
                      <td className="py-1.5 tabular-nums">{info.target && r.clicksPerDay !== null ? `${Math.round((r.clicksPerDay / info.target) * 100)}%` : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-2 text-sm text-zinc-500">No report yet. The first one becomes your starting point.</p>
          )}
        </section>
      )}
    </div>
  );
}
