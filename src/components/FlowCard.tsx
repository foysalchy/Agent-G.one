"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { Target } from "@/lib/targets";
import TargetPicker from "./TargetPicker";

type Flow = { sales: boolean; targets: Target[]; on: boolean; autoMode: boolean; hunt: boolean; mail: boolean; replies: boolean; email: boolean; inbox: boolean; inboxCheck: { at: string; error: string } | null; officeOnly: boolean; nonStop: boolean; now: string; hours: string; waiting: number; queuedAt: string | null; startAt: string | null };

/** Shows the hand-over chain of the sales work and switches it on or off. */
export default function FlowCard({ projectId, canManage, version }: { projectId: string; canManage: boolean; version: number }) {
  const [f, setF] = useState<Flow | null>(null);
  const [error, setError] = useState("");
  const [time, setTime] = useState(""); // only what the Chairman typed
  const [saved, setSaved] = useState(false);
  const [places, setPlaces] = useState<Target[] | null>(null); // unsaved changes
  const load = useCallback(() => api<Flow>(`/api/projects/${projectId}/flow`).then(setF).catch(() => {}), [projectId]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load, version]);
  // only for projects that do sales work
  if (!f || !f.sales) return null;

  const current = f.startAt ? new Date(f.startAt).toTimeString().slice(0, 5) : "";
  const save = (body: { targets?: Target[]; on?: boolean; officeOnly?: boolean; nonStop?: boolean; startAt?: string }) =>
    api<Flow>(`/api/projects/${projectId}/flow`, "PATCH", body)
      .then((x) => {
        setF(x);
        setError("");
        if (body.targets) setPlaces(null);
        if (body.startAt) {
          setTime("");
          setSaved(true);
        }
      })
      .catch((x) => setError(x instanceof Error ? x.message : "Could not save"));
  function setStart(e: React.FormEvent) {
    e.preventDefault();
    const [h, m] = (time || current).split(":").map(Number);
    const at = new Date();
    at.setHours(h, m, 0, 0);
    void save({ startAt: at.toISOString() });
  }

  const steps = [
    { name: "Find leads", note: f.nonStop ? "again and again, 24/7" : "once a day", ok: f.hunt },
    { name: "Check email", note: "at once, free", ok: true },
    { name: "Write and send", note: !f.on ? "waits for its own time" : f.officeOnly ? "after finding, in sending hours" : "right after finding ends", ok: f.mail && f.email },
    { name: "Answer replies", note: "client mail seen within 2 minutes", ok: f.replies && f.inbox },
  ];

  return (
    <section className="rounded-lg border border-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">Sales flow</h2>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.on}
            disabled={!canManage}
            onChange={(e) => void save({ on: e.target.checked })}
          />
          Hand over automatically
        </label>
      </div>
      <ol className="mt-3 flex flex-wrap items-stretch gap-2">
        {steps.map((s, i) => (
          <li key={s.name} className="flex items-center gap-2">
            <div className="rounded-lg border border-line px-3 py-2">
              <p className="text-sm font-medium"><span aria-hidden className={s.ok ? "text-emerald-600" : "text-amber-600"}>● </span>{s.name}</p>
              <p className="text-xs text-zinc-500">{s.ok ? s.note : "off or not set up"}</p>
            </div>
            {i < steps.length - 1 && <span aria-hidden className="text-zinc-500">→</span>}
          </li>
        ))}
      </ol>
      <div className="mt-3">
        <TargetPicker value={places ?? f.targets} onChange={setPlaces} disabled={!canManage} />
        {places && (
          <button type="button" onClick={() => void save({ targets: places })} className="mt-2 rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white dark:bg-white dark:text-zinc-900">Save countries</button>
        )}
      </div>
      {f.hunt && canManage && (
        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <input type="checkbox" checked={f.nonStop} onChange={(e) => void save({ nonStop: e.target.checked })} />
          Work 24/7, no fixed time <span className="text-xs text-zinc-500">(uses much more AI; stops at the daily token budget)</span>
        </label>
      )}
      {f.nonStop && <p className="mt-1 text-xs text-zinc-500">Right now: {f.now}.</p>}
      {f.hunt && canManage && !f.nonStop && (
        <form onSubmit={setStart} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            Start every day at
            <input type="time" required value={time || current} onChange={(e) => { setTime(e.target.value); setSaved(false); }} className="rounded-lg border border-line px-2 py-1" />
          </label>
          <button className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white dark:bg-white dark:text-zinc-900">Save time</button>
          <span className="text-xs text-zinc-500">{saved ? "Saved." : "Your computer's time. The other steps follow by themselves."}</span>
        </form>
      )}
      {canManage && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.officeOnly} onChange={(e) => void save({ officeOnly: e.target.checked })} />
          Send new mail only between {f.hours} <span className="text-xs text-zinc-500">(off: it goes as soon as it is ready; replies never wait)</span>
        </label>
      )}
      <div className="mt-3 space-y-1 text-xs">
        <p className="text-zinc-500">{f.waiting} checked lead{f.waiting === 1 ? "" : "s"} not written to yet.{f.queuedAt && ` Mail team queued for ${new Date(f.queuedAt).toLocaleString()}.`}</p>
        {f.inboxCheck &&
          (f.inboxCheck.error ? (
            <p className="text-red-500">The inbox could not be read at {new Date(f.inboxCheck.at).toLocaleTimeString()}: {f.inboxCheck.error}</p>
          ) : (
            <p className="text-zinc-500">Inbox last checked for client mail at {new Date(f.inboxCheck.at).toLocaleTimeString()}.</p>
          ))}
        {!f.replies && <p className="font-medium text-red-500">The replies job is off: client mail is not read or answered. Switch the jobs on below.</p>}
        {!f.mail && <p className="text-amber-600">The proposals job is off, so nothing is mailed. Switch it on below.</p>}
        {!f.email && <p className="text-amber-600">Email sending is not set up (Settings → Connections).</p>}
        {!f.autoMode && <p className="text-amber-600">Auto mode is off: each email waits for your approval, and is not sent if you do not answer within 2 hours. For a fully hands-free flow, switch Auto mode on.</p>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
    </section>
  );
}
