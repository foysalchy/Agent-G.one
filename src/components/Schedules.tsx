"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

type Sched = { id: string; name: string; goal: string; intervalMinutes: number; enabled: boolean; dailyTokenCap: number; lastRunAt: string | null; nextRunAt: string; lastNote: string; byFlow?: boolean; mailFirst?: boolean };

const input = "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900";

const PRESETS: { label: string; name: string; goal: string }[] = [
  {
    label: "Daily sales cycle",
    name: "Daily sales cycle",
    goal:
      "Run ONE sales cycle for the Lead Gen & Sales team and report briefly. (1) Inbox Manager: read new replies, triage them and update lead statuses; ignore auto-replies and honour STOP. (2) Outreach Specialist: answer replies on the leads you own. (3) Lead Researcher: find up to 10 NEW businesses in [TARGET: niche + city/country] that need a website or SEO (no website, broken or outdated website), find the decision maker and email from the company's own site, save each lead and verify the email. (4) Outreach Specialist: email verified leads you do not already have in progress, within the daily cap and sending hours. Only the Lead Gen & Sales department works on this; skip everything else.",
  },
  {
    label: "Weekly SEO & content",
    name: "Weekly SEO & content",
    goal: "Run the SEO & Content team: audit the site we manage with check_website, update the keyword plan, and write two new search-optimised articles from the content calendar. Save everything in the project folder and report what changed.",
  },
  {
    label: "Dropshipping: daily operations",
    name: "Store daily operations",
    goal: "Run today's store operations and report briefly. (1) Order Analyst: review recent orders, list what is unpaid, unfulfilled or late and what I must do (supplier orders, tracking). (2) Customer Support: handle new customer messages if email is connected. (3) Store Manager: check live products for missing SEO fields or weak descriptions and prepare fixes. (4) Growth Lead: one SEO blog draft and up to 5 new genuine backlink opportunities. Only the people needed should work; publish nothing without approval.",
  },
  {
    label: "Dropshipping: weekly product research",
    name: "Weekly winning product research",
    goal: "Product research for my Shopify store in the niche [NICHE] for customers in [COUNTRY]. Product Researcher: shortlist 5 candidate products with sources. Sourcing & Pricing Analyst: verify supplier cost, shipping time and margin. Pick the best 2, have the Product Copywriter and Graphic Designer prepare listing text and visuals, and the Store Manager add them as DRAFT products. Report why they were chosen, the risks, and what to test.",
  },
  { label: "Custom", name: "", goal: "" },
];

const INTERVALS: [string, number][] = [["Every hour", 60], ["Every 3 hours", 180], ["Every 6 hours", 360], ["Every 12 hours", 720], ["Every day", 1440], ["Every week", 10080]];

export default function Schedules({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const [rows, setRows] = useState<Sched[]>([]);
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState(0);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<Sched[]>(`/api/projects/${projectId}/schedules`).then(setRows).catch(() => {});
  }, [projectId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    setMsg("");
    try {
      await fn();
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  };

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = e.currentTarget;
    const v = (k: string) => (f.elements.namedItem(k) as HTMLInputElement).value;
    await act(async () => {
      await api(`/api/projects/${projectId}/schedules`, "POST", { name: v("name"), goal: v("goal"), intervalMinutes: Number(v("interval")), dailyTokenCap: Number(v("cap")) });
      setOpen(false);
    });
  }

  const p = PRESETS[preset];
  return (
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Auto-run schedules <span className="text-xs font-normal text-zinc-500">the company works on its own</span></h2>
        {canManage && <button onClick={() => setOpen((o) => !o)} className={btn}>{open ? "Cancel" : "+ Schedule"}</button>}
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {msg && <p className="mt-2 text-sm text-emerald-700">{msg}</p>}
      <p className="mt-1 text-xs text-zinc-500">Runs only while the server is running. Each schedule skips a turn if a run is still going or the project already used its token budget in the last 24h. Email sending still obeys the daily cap, sending hours and your approval settings.</p>

      {open && (
        <form key={preset} onSubmit={create} className="mt-3 space-y-2 rounded-md bg-zinc-50 p-3 dark:bg-zinc-900">
          <select value={preset} onChange={(e) => setPreset(Number(e.target.value))} className={input}>
            {PRESETS.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}
          </select>
          <input name="name" defaultValue={p.name} placeholder="Name" required className={input} />
          <textarea name="goal" defaultValue={p.goal} rows={6} required placeholder="What should the team do each time?" className={input} />
          <div className="grid gap-2 sm:grid-cols-2">
            <select name="interval" defaultValue={1440} className={input}>{INTERVALS.map(([l, m]) => <option key={m} value={m}>{l}</option>)}</select>
            <input name="cap" type="number" defaultValue={0} min={0} step={10000} className={input} title="Max tokens per 24h for this project" />
          </div>
          <p className="text-xs text-zinc-500">Second box = optional token limit per 24h for this project (0 = no limit). Replace [TARGET…] in the goal before saving.</p>
          <button className={btn}>Create schedule</button>
        </form>
      )}

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">No schedules yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((s) => (
            <li key={s.id} className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{s.name}</span>
                {s.byFlow ? <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px]">after lead hunting</span> : <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] dark:bg-zinc-800">{s.name.startsWith("Once: ") ? "once" : "every"} {s.name.startsWith("Once: ") ? "" : s.intervalMinutes >= 1440 ? `${s.intervalMinutes / 1440}d` : s.intervalMinutes >= 60 ? `${s.intervalMinutes / 60}h` : `${s.intervalMinutes}m`}</span>}
                {s.mailFirst && <span className="text-[11px] text-zinc-500">AI only when new mail</span>}
                <span className={`rounded-full px-2 py-0.5 text-[11px] ${s.enabled ? "bg-emerald-100 text-emerald-800" : "bg-zinc-200 text-zinc-600"}`}>{s.enabled ? "on" : "paused"}</span>
                {canManage && (
                  <span className="ml-auto flex gap-2 text-xs">
                    <button onClick={() => act(async () => setMsg((await api<{ note: string }>(`/api/schedules/${s.id}/run`, "POST")).note))} className="underline">Run now</button>
                    <button onClick={() => act(() => api(`/api/schedules/${s.id}`, "PATCH", { enabled: !s.enabled }))} className="underline">{s.enabled ? "Pause" : "Resume"}</button>
                    <button onClick={() => confirm("Delete this schedule?") && act(() => api(`/api/schedules/${s.id}`, "DELETE"))} className="text-red-600 underline">Delete</button>
                  </span>
                )}
              </div>
              <div className="mt-1 line-clamp-2 text-xs text-zinc-500">{s.goal}</div>
              <div className="mt-1 text-xs text-zinc-500">Next: {!s.enabled ? "paused" : s.byFlow ? "by itself, when lead hunting ends" : new Date(s.nextRunAt).toLocaleString()}{s.lastNote ? ` · Last: ${s.lastNote}` : ""}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
