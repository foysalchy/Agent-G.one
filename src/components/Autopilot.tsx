"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { whenText } from "@/lib/dayPlan";
import type { Target } from "@/lib/targets";
import TargetPicker from "./TargetPicker";

type Pack = {
  id: string;
  name: string;
  description: string;
  fields: { niche: string; location: string; offer: string };
  prefill: { niche: string; location: string; offer: string };
  hasTeam: boolean;
  needs: { key: string; label: string; ok: boolean }[];
  jobs: { name: string; every: number; startAfter: number }[];
  startAt: string | null;
  active: number;
};
type Item = { id: string; kind: string; key: string; title: string; status: string; url: string; note: string };
type Info = { flowOn?: boolean; targets?: Target[]; affiliate?: { perDay: number; items: Item[] }; aiKey: boolean; packs: Pack[] };

const input = "w-full rounded-lg border border-line px-3.5 py-2.5 text-sm";
const ICON: Record<string, string> = { "full-company": "🏢", "client-hunting": "🎯", dropshipping: "🛍️", "amazon-affiliate": "📦", "seo-content": "🔎", "web-dev": "💻" };
const ORDER = ["full-company", "seo-content", "web-dev", "client-hunting", "amazon-affiliate"];
const rank = (id: string) => (ORDER.indexOf(id) + 1 || 99);

export default function Autopilot({ projectId, canManage, onChanged, onConnect, initial = "" }: { projectId: string; canManage: boolean; onChanged: () => void; onConnect: () => void; initial?: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [sel, setSel] = useState(initial);
  const [saver, setSaver] = useState(true);
  const [picked, setPicked] = useState<Target[] | null>(null); // only once the Chairman changed it
  const [time, setTime] = useState(""); // only what the Chairman typed
  const [soon] = useState(() => new Date(Date.now() + 120_000).toTimeString().slice(0, 5));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<Info>(`/api/projects/${projectId}/autopilot`).then(setInfo).catch((e) => setError(e.message));
  }, [projectId]);
  useEffect(() => load(), [load]);

  async function send(body: Record<string, unknown>, done: (r: { jobs?: number; addedAgents?: number }) => string) {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const r = await api<{ jobs?: number; addedAgents?: number }>(`/api/projects/${projectId}/autopilot`, "POST", body);
      setMsg(done(r));
      load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
    setBusy(false);
  }

  // the typed time, else the one in force, else a couple of minutes from now
  const timeFor = (p: Pack) => time || (p.startAt ? new Date(p.startAt).toTimeString().slice(0, 5) : soon);
  function startAt(p: Pack) {
    const [h, m] = timeFor(p).split(":").map(Number);
    const at = new Date();
    at.setHours(h, m, 0, 0);
    return at.toISOString();
  }

  function start(e: React.FormEvent<HTMLFormElement>, pack: Pack) {
    e.preventDefault();
    const f = e.currentTarget;
    const v = (k: string) => (f.elements.namedItem(k) as HTMLInputElement | null)?.value ?? "";
    const on = (k: string) => (f.elements.namedItem(k) as HTMLInputElement | null)?.checked ?? false;
    void send(
      { action: "start", perDay: pack.id === "amazon-affiliate" ? Number(v("perDay")) || 3 : undefined, pack: pack.id, niche: v("niche"), location: v("location"), targets: sales(pack) ? targets : undefined, offer: v("offer"), saver: pack.id === "amazon-affiliate" ? false : saver, tokenCap: Number(v("cap")) || 0, autoSend: on("autoSend"), startAt: startAt(pack) },
      (r) => `Autopilot is on: ${r.jobs} jobs${r.addedAgents ? `, ${r.addedAgents} people added to the team` : ""}. The first one starts at ${timeFor(pack)}.`,
    );
  }

  const targets = picked ?? info?.targets ?? [];
  const sales = (p: Pack) => p.id === "client-hunting" || p.id === "full-company";

  if (!info) return error ? <p className="text-sm text-red-600">{error}</p> : null;
  const pack = info.packs.find((p) => p.id === sel);
  return (
    <section className="rounded-lg border border-line">
      <h2 className="text-lg">Autopilot <span className="text-sm font-normal text-zinc-500">ready-made 24/7 work</span></h2>
      <p className="mb-4 text-sm text-zinc-500">Pick one, answer three questions, and the team repeats the work on its own while this server is running.</p>

      {!info.aiKey && <p className="mb-3 rounded-xl bg-accent-soft p-3 text-sm">No AI key yet, so jobs will fail. <button onClick={onConnect} className="font-semibold text-accent underline">Add a key</button></p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[...info.packs].sort((a, b) => rank(a.id) - rank(b.id)).map((p) => (
          <button key={p.id} type="button" onClick={() => { setSel(sel === p.id ? "" : p.id); setTime(""); setMsg(""); setError(""); }} aria-pressed={sel === p.id} className={`rounded-xl border p-3.5 text-left ${sel === p.id ? "border-accent bg-accent-soft" : "border-line hover:border-zinc-400"}`}>
            <div className="flex items-center justify-between">
              <span className="text-2xl" aria-hidden>{ICON[p.id]}</span>
              {p.active > 0 && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">ON · {p.active} jobs</span>}
            </div>
            <div className="mt-2 text-sm font-semibold">{p.name}</div>
            <div className="mt-1 text-xs text-zinc-500">{p.description}</div>
          </button>
        ))}
      </div>


      {msg && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{msg}</p>}
      {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

      {pack && (
        <div className="mt-4 rounded-xl border border-line p-4">
          <h3 className="mb-1 text-sm">You choose one time</h3>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2">
              Start every day at
              <input type="time" required form={`ap-${pack.id}`} disabled={!canManage} value={timeFor(pack)} onChange={(e) => setTime(e.target.value)} className="rounded-lg border border-line px-2 py-1" />
            </label>
            {pack.active > 0 && canManage && (
              <button type="button" disabled={busy} onClick={async () => { setBusy(true); setError(""); setMsg(""); try { await api(`/api/projects/${projectId}/flow`, "PATCH", { startAt: startAt(pack) }); setMsg(`Time saved: ${timeFor(pack)}. The job instructions were not changed.`); setTime(""); load(); onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "Could not save"); } setBusy(false); }} className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">Save time only</button>
            )}
            <span className="text-xs text-zinc-500">Your computer&apos;s time. Everything else follows by itself.</span>
          </div>
          <ul className="mb-3 space-y-1.5 text-sm">
            {pack.jobs.map((j) => (
              <li key={j.name} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span>{j.name.replace("Autopilot: ", "")}</span>
                <span className="text-xs text-zinc-500">{whenText(j, pack.jobs, pack.id === "amazon-affiliate" ? false : saver, info.flowOn !== false)}</span>
              </li>
            ))}
          </ul>
          {pack.needs.length > 0 && (
            <ul className="mb-3 flex flex-wrap gap-2 text-xs">
              {pack.needs.map((n) => (
                <li key={n.key} className={`rounded-full px-2.5 py-1 ${n.ok ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{n.ok ? "✓" : "✗"} {n.label}</li>
              ))}
              {pack.needs.some((n) => !n.ok) && <li><button type="button" onClick={onConnect} className="text-accent underline">Connect missing ones in Settings → Connections</button></li>}
            </ul>
          )}
          {!pack.hasTeam && <p className="mb-3 text-xs text-zinc-500">The needed team is not in this project yet. It will be added under your CEO.</p>}

          {canManage ? (
            <form key={pack.id} id={`ap-${pack.id}`} onSubmit={(e) => start(e, pack)} className="space-y-3">
              <input name="niche" required defaultValue={pack.prefill.niche} placeholder={pack.fields.niche} aria-label={pack.fields.niche} className={input} />
              {sales(pack) ? (
                <TargetPicker value={targets} onChange={setPicked} />
              ) : (
                <input name="location" required defaultValue={pack.prefill.location} placeholder={pack.fields.location} aria-label={pack.fields.location} className={input} />
              )}
              <input name="offer" required defaultValue={pack.prefill.offer} placeholder={pack.fields.offer} aria-label={pack.fields.offer} className={input} />
              {pack.id === "amazon-affiliate" ? (
                <>
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    New product pages a day
                    <input name="perDay" type="number" min={1} max={10} defaultValue={info.affiliate?.perDay ?? 3} className="w-20 rounded-lg border border-line px-3 py-1.5 text-sm" />
                  </label>
                  <p className="text-xs text-amber-600">Pages go live on your shop without anyone reading them first. Look through a few every week: wrong or thin pages can hurt your Amazon Associates account and Google ranking. Turning this on also switches on the team&apos;s browser access.</p>
                </>
              ) : (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={saver} onChange={(e) => setSaver(e.target.checked)} className="mt-1" />
                  <span>Saver: the extra jobs run less often (recommended to start; each run costs AI credit).</span>
                </label>
              )}
              <label className="flex flex-wrap items-center gap-2 text-sm">
                Token limit per 24h (0 = no limit)
                <input name="cap" type="number" min={0} step={100000} defaultValue={0} className="w-36 rounded-lg border border-line px-3 py-1.5 text-sm" />
              </label>
              {(pack.id === "client-hunting" || pack.id === "full-company") && (
                <label className="flex items-start gap-2 text-sm">
                  <input name="autoSend" type="checkbox" className="mt-1" />
                  <span><b>Work without asking me.</b> This turns on <b>Auto mode</b> for the whole project: emails are sent and other critical actions are approved automatically (money spending on ads and shop publishing still follow their own settings). Off = every email waits for your approval.</span>
                </label>
              )}
              {pack.active > 0 && <p className="text-xs text-amber-600">“Restart with these answers” writes the job instructions again from the three boxes; extra rules added to them are lost. To change only the time, use “Save time only”.</p>}
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} className="rounded-md bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">{busy ? "Working…" : pack.active ? "Restart with these answers" : "Turn autopilot on"}</button>
                {pack.active > 0 && <button type="button" disabled={busy} onClick={() => send({ action: "stop", pack: pack.id }, () => "Autopilot paused. Jobs already running will finish.")} className="rounded-lg border border-red-400 px-4 py-2.5 text-sm text-red-600">Turn off</button>}
              </div>
            </form>
          ) : (
            <p className="text-sm text-zinc-500">Only the owner or an admin can switch autopilot on.</p>
          )}
          {pack.id === "amazon-affiliate" && !!info.affiliate?.items.length && (
            <div className="mt-4">
              <h3 className="mb-1 text-sm">Affiliate pages</h3>
              <ul className="space-y-1.5 text-sm">
                {info.affiliate.items.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${i.status === "PUBLISHED" ? "bg-emerald-100 text-emerald-800" : i.status === "FAILED" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{i.status === "PUBLISHED" ? "Live" : i.status === "FAILED" ? "Problem" : "Not checked yet"}</span>
                    {i.url ? <a href={i.url} target="_blank" rel="noreferrer" className="underline">{i.title}</a> : <span>{i.title}</span>}
                    <span className="text-xs text-zinc-500">{i.kind === "ARTICLE" ? "article" : i.key}{i.note ? ` · ${i.note}` : ""}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
