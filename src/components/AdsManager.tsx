"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

type Campaign = { id: string; name: string; status: string; effectiveStatus: string; objective: string; dailyBudget: number | null };
type Insight = { campaignId: string; spend: number; impressions: number; clicks: number; ctr: number; cpc: number; results: number };
type Data = { connected: boolean; error?: string; account?: { name: string; currency: string }; maxDailyBudget?: number; campaigns?: Campaign[]; insights?: Insight[] };

const input = "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900";

export default function AdsManager({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const router = useRouter();
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<Data>(`/api/projects/${projectId}/ads`).then(setD).catch(() => {});
  }, [projectId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  async function toggle(c: Campaign) {
    const next = c.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
    if (next === "ACTIVE" && !confirm(`Turn ON "${c.name}"? It will start spending real money.`)) return;
    setError("");
    try {
      await api(`/api/projects/${projectId}/ads`, "POST", { campaignId: c.id, status: next });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  async function budget(c: Campaign) {
    const v = prompt(`New daily budget for "${c.name}" (${d?.account?.currency ?? ""}, max ${d?.maxDailyBudget})?`, String(c.dailyBudget ?? ""));
    if (!v) return;
    setError("");
    try {
      await api(`/api/projects/${projectId}/ads`, "POST", { campaignId: c.id, dailyBudget: Number(v) });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  async function command(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = ((e.currentTarget.elements.namedItem("text") as HTMLTextAreaElement).value || "").trim();
    if (!text) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ runId: string }>(`/api/projects/${projectId}/command`, "POST", { text });
      router.push(`/runs/${r.runId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setBusy(false);
    }
  }

  if (!d) return <p className="text-sm text-zinc-500">Loading…</p>;
  if (!d.connected)
    return (
      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-1 font-medium">Facebook Ads</h2>
        <p className="text-sm text-zinc-500">Not connected. Add your Meta access token and ad account under Integrations, then you can see campaigns here, switch them on/off and command your Ads Manager.</p>
      </section>
    );
  const by = new Map((d.insights ?? []).map((i) => [i.campaignId, i]));
  const cur = d.account?.currency ?? "";
  return (
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="font-medium">Facebook Ads <span className="text-xs font-normal text-zinc-500">{d.account ? `${d.account.name} · ${cur}` : ""}</span></h2>
        <button onClick={load} className="text-xs underline">refresh</button>
      </div>
      {d.error && <p className="text-sm text-red-600">{d.error}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {d.campaigns && (
        d.campaigns.length === 0 ? <p className="text-sm text-zinc-500">No campaigns yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-zinc-500">
                <tr><th className="pb-1 pr-3">Campaign</th><th className="pr-3">Status</th><th className="pr-3">Budget/day</th><th className="pr-3">7d spend</th><th className="pr-3">Clicks</th><th className="pr-3">CTR</th><th className="pr-3">CPC</th><th /></tr>
              </thead>
              <tbody>
                {d.campaigns.map((c) => {
                  const i = by.get(c.id);
                  return (
                    <tr key={c.id} className="border-t border-zinc-200 dark:border-zinc-800">
                      <td className="py-2 pr-3 font-medium">{c.name}<div className="text-xs font-normal text-zinc-500">{c.objective}</div></td>
                      <td className="pr-3"><span className={`rounded-full px-2 py-0.5 text-[11px] ${c.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800" : "bg-zinc-200 text-zinc-600"}`}>{c.effectiveStatus.toLowerCase()}</span></td>
                      <td className="pr-3">{c.dailyBudget ?? "ad set"}</td>
                      <td className="pr-3">{i ? i.spend.toFixed(2) : "–"}</td>
                      <td className="pr-3">{i ? i.clicks : "–"}</td>
                      <td className="pr-3">{i ? `${i.ctr.toFixed(2)}%` : "–"}</td>
                      <td className="pr-3">{i ? i.cpc.toFixed(2) : "–"}</td>
                      <td className="whitespace-nowrap text-xs">
                        {canManage && <><button onClick={() => toggle(c)} className="underline">{c.status === "ACTIVE" ? "Turn off" : "Turn on"}</button> · <button onClick={() => budget(c)} className="underline">budget</button></>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}
      {canManage && (
        <form onSubmit={command} className="mt-4 space-y-2">
          <label className="text-sm font-medium">Command your ads team</label>
          <textarea name="text" rows={2} className={input} placeholder='e.g. "Analyse last week and pause campaigns with CTR under 0.8%" or "Create a leads campaign called Spring Offer"' />
          <button disabled={busy} className={btn}>{busy ? "Sending…" : "Send command"}</button>
          <p className="text-xs text-zinc-500">The CEO routes it to the Ads Manager. Turning campaigns on, raising budgets or creating campaigns waits for your approval (even in Auto mode) unless you allowed Auto mode in Integrations. Budgets never exceed the cap ({d.maxDailyBudget} {cur}/day).</p>
        </form>
      )}
    </section>
  );
}
