"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

type Data = {
  prices: { in: number; out: number };
  totals: { tokens: number; tokensIn: number; tokensOut: number; costUsd: number; runs: number };
  last24h: { tokens: number; costUsd: number };
  credit: { loaded: number; spentSince: number; remaining: number | null };
  agentsTotal: number;
  workingNow: number;
  runningRuns: { id: string; project: string; goal: string; source: string }[];
  working: { agentId: string; agent: string; role: string; project: string; runId: string; task: string }[];
  roster: { id: string; name: string; role: string; project: string; working: boolean; last: string; lastAt: string | null }[];
  series: { date: string; tokens: number; cost: number; runs: number }[];
  leads: number;
  emails24h: number;
  pendingApprovals: number;
};

const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const usd = (n: number) => `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}`;

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`font-serif text-2xl ${tone ?? ""}`}>{value}</div>
      {sub && <div className="text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

function Chart({ series }: { series: Data["series"] }) {
  const max = Math.max(4, ...series.map((s) => s.tokens));
  const W = 560, H = 140, pad = 22;
  const bw = (W - pad) / series.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full" role="img" aria-label="Tokens used per day">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={pad} x2={W} y1={H - t * (H - 10)} y2={H - t * (H - 10)} stroke="currentColor" opacity={0.12} />
          <text x={0} y={H - t * (H - 10) + 3} fontSize={9} fill="currentColor" opacity={0.5}>{fmt(Math.round(max * t))}</text>
        </g>
      ))}
      {series.map((s, i) => {
        const h = (s.tokens / max) * (H - 10);
        const x = pad + i * bw + 3;
        return (
          <g key={s.date}>
            <rect x={x} y={H - h} width={Math.max(2, bw - 6)} height={h} rx={3} fill="var(--accent)" opacity={s.tokens ? 0.9 : 0.15}>
              <title>{`${s.date}: ${s.tokens.toLocaleString()} tokens · ${s.runs} runs · ~${usd(s.cost)}`}</title>
            </rect>
            {i % 2 === 0 && <text x={x + bw / 2 - 3} y={H + 14} fontSize={9} textAnchor="middle" fill="currentColor" opacity={0.55}>{s.date.slice(5)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export default function Overview({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [showRoster, setShowRoster] = useState(false);

  const load = useCallback(() => {
    api<Data>(`/api/workspaces/${workspaceId}/overview`).then(setD).catch((e) => setError(e.message));
  }, [workspaceId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setD(null);
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  async function setCredit() {
    const v = prompt("How much prepaid credit did you load in the Anthropic Console (USD)? The dashboard will estimate the balance from now on.");
    if (v === null) return;
    try {
      await api(`/api/workspaces/${workspaceId}`, "PATCH", { creditUsd: Number(v) });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  if (error) return <p className="mb-6 text-sm text-red-600">{error}</p>;
  if (!d) return <p className="mb-6 text-sm text-zinc-500">Loading overview…</p>;
  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-medium">Overview</h2>
        <span className="text-xs text-zinc-500">live · refreshes every 5s</span>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Credit used (estimate)" value={usd(d.totals.costUsd)} sub={`${fmt(d.totals.tokens)} tokens · ${d.totals.runs} runs`} />
        <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          <div className="text-xs text-zinc-500">Credit left (estimate)</div>
          <div className="font-serif text-2xl">{d.credit.remaining === null ? "–" : usd(d.credit.remaining)}</div>
          <div className="text-xs text-zinc-500">
            {d.credit.remaining === null ? "Set your loaded credit" : `of ${usd(d.credit.loaded)} loaded`}
            {canManage && <> · <button onClick={setCredit} className="underline">{d.credit.loaded ? "update" : "set"}</button></>}
          </div>
        </div>
        <Stat label="Agents working now" value={`${d.workingNow} / ${d.agentsTotal}`} sub={`${d.runningRuns.length} run${d.runningRuns.length === 1 ? "" : "s"} in progress`} tone={d.workingNow ? "text-emerald-600" : ""} />
        <Stat label="Last 24h" value={`${fmt(d.last24h.tokens)}`} sub={`tokens · ~${usd(d.last24h.costUsd)}`} />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <Stat label="Leads" value={String(d.leads)} />
        <Stat label="Emails sent (24h)" value={String(d.emails24h)} />
        <Stat label="Waiting for approval" value={String(d.pendingApprovals)} tone={d.pendingApprovals ? "text-amber-600" : ""} />
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        Cost is estimated from token counts at ${d.prices.in}/${d.prices.out} per million input/output tokens (change with PRICE_IN_PER_MTOK / PRICE_OUT_PER_MTOK in .env). Your real balance is in the Anthropic Console.
      </p>

      <div className="mt-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h3 className="mb-2 text-sm font-medium">Tokens per day (last 14 days)</h3>
        <Chart series={d.series} />
      </div>

      <div className="mt-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h3 className="mb-2 text-sm font-medium">Working right now</h3>
        {d.working.length === 0 ? (
          <p className="text-sm text-zinc-500">Nobody is working. Start a run or enable a schedule.</p>
        ) : (
          <ul className="space-y-2">
            {d.working.map((w) => (
              <li key={w.runId + w.agentId} className="flex flex-wrap items-start gap-2 text-sm">
                <span className="mt-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-500" />
                <Link href={`/runs/${w.runId}`} className="font-medium underline">{w.agent}</Link>
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{w.project}</span>
                <span className="basis-full text-xs text-zinc-500 sm:basis-auto sm:flex-1">{w.task}</span>
              </li>
            ))}
          </ul>
        )}
        <button onClick={() => setShowRoster((s) => !s)} className="mt-3 text-xs underline">{showRoster ? "Hide" : "Show"} all agents &amp; last assignment ({d.roster.length})</button>
        {showRoster && (
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {d.roster.map((a) => (
              <li key={a.id} className="rounded-md border border-zinc-200 p-2 text-xs dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${a.working ? "animate-pulse bg-emerald-500" : "bg-zinc-300"}`} />
                  <span className="font-medium">{a.name}</span>
                  <span className="text-zinc-500">{a.project}</span>
                  <span className="ml-auto rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] dark:bg-zinc-800">{a.working ? "working" : "idle"}</span>
                </div>
                <div className="mt-1 line-clamp-2 text-zinc-500">{a.last || "No assignment yet"}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
