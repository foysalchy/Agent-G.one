/* eslint-disable @typescript-eslint/no-explicit-any */
import { getSecrets } from "./secrets";

export interface FbConfig {
  token: string;
  accountId: string; // digits only
  maxDailyBudget: number; // major currency units; hard cap enforced here, not by the model
  allowAuto: boolean; // may auto mode approve spend-increasing actions?
}

const base = () => process.env.FB_GRAPH_BASE || "https://graph.facebook.com/v21.0";

export async function fbConfig(projectId: string): Promise<FbConfig> {
  const c = (await getSecrets(projectId)).fbads;
  if (!c?.token || !c.accountId) throw new Error("Facebook Ads is not connected for this project");
  return c;
}

async function graph(cfg: FbConfig, method: "GET" | "POST", path: string, params: Record<string, string | number | boolean> = {}) {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const url = `${base()}${path}${method === "GET" && qs.size ? `?${qs}` : ""}`;
  const res = await fetch(url, {
    method,
    signal: AbortSignal.timeout(30_000),
    headers: { authorization: `Bearer ${cfg.token}`, ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: method === "POST" ? qs.toString() : undefined,
  });
  const j = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || j.error) throw new Error(`Facebook: ${j.error?.message ?? res.status}${j.error?.error_user_msg ? ` - ${j.error.error_user_msg}` : ""}`);
  return j;
}

const acct = (cfg: FbConfig) => `/act_${cfg.accountId}`;
// Graph returns budgets in minor currency units (e.g. cents)
const toMajor = (v: unknown) => (v == null ? null : Number(v) / 100);

export type Campaign = { id: string; name: string; status: string; effectiveStatus: string; objective: string; dailyBudget: number | null };
export type Insight = { campaignId: string; spend: number; impressions: number; clicks: number; ctr: number; cpc: number; results: number };

export async function account(cfg: FbConfig) {
  const j = await graph(cfg, "GET", acct(cfg), { fields: "name,currency,account_status" });
  return { name: j.name as string, currency: j.currency as string, status: j.account_status as number };
}

export async function listCampaigns(cfg: FbConfig): Promise<Campaign[]> {
  const j = await graph(cfg, "GET", `${acct(cfg)}/campaigns`, { fields: "id,name,status,effective_status,objective,daily_budget", limit: 100 });
  return (j.data ?? []).map((c: any) => ({ id: c.id, name: c.name, status: c.status, effectiveStatus: c.effective_status, objective: c.objective, dailyBudget: toMajor(c.daily_budget) }));
}

export async function campaignInsights(cfg: FbConfig, datePreset = "last_7d"): Promise<Insight[]> {
  const j = await graph(cfg, "GET", `${acct(cfg)}/insights`, { level: "campaign", date_preset: datePreset, fields: "campaign_id,spend,impressions,clicks,ctr,cpc,actions", limit: 100 });
  return (j.data ?? []).map((r: any) => ({
    campaignId: r.campaign_id,
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    clicks: Number(r.clicks ?? 0),
    ctr: Number(r.ctr ?? 0),
    cpc: Number(r.cpc ?? 0),
    results: (r.actions ?? []).filter((a: any) => /lead|purchase|link_click|messaging/.test(a.action_type)).reduce((s: number, a: any) => s + Number(a.value), 0),
  }));
}

export async function setCampaignStatus(cfg: FbConfig, campaignId: string, status: "ACTIVE" | "PAUSED") {
  if (!/^\d+$/.test(campaignId)) throw new Error("Invalid campaign id");
  await graph(cfg, "POST", `/${campaignId}`, { status });
}

/** Sets the daily budget (major units). Enforces the project's hard cap. Uses campaign budget, else splits across ad sets. */
export async function setDailyBudget(cfg: FbConfig, campaignId: string, dailyBudget: number) {
  if (!/^\d+$/.test(campaignId)) throw new Error("Invalid campaign id");
  if (!(dailyBudget > 0)) throw new Error("Budget must be positive");
  if (dailyBudget > cfg.maxDailyBudget) throw new Error(`Refused: ${dailyBudget} exceeds the project's maximum daily budget of ${cfg.maxDailyBudget}`);
  const minor = Math.round(dailyBudget * 100);
  const c = await graph(cfg, "GET", `/${campaignId}`, { fields: "daily_budget" });
  if (c.daily_budget) {
    await graph(cfg, "POST", `/${campaignId}`, { daily_budget: minor });
    return "campaign budget updated";
  }
  const sets = await graph(cfg, "GET", `/${campaignId}/adsets`, { fields: "id", limit: 50 });
  const ids: string[] = (sets.data ?? []).map((s: any) => s.id);
  if (!ids.length) throw new Error("This campaign has no campaign-level budget and no ad sets to budget");
  const each = Math.max(1, Math.floor(minor / ids.length));
  for (const id of ids) await graph(cfg, "POST", `/${id}`, { daily_budget: each });
  return `budget split across ${ids.length} ad set(s)`;
}

/** Creates an empty campaign shell, ALWAYS paused. Ad sets/creatives are set up in Ads Manager. */
export async function createCampaign(cfg: FbConfig, name: string, objective: string) {
  const allowed = ["OUTCOME_TRAFFIC", "OUTCOME_LEADS", "OUTCOME_SALES", "OUTCOME_AWARENESS", "OUTCOME_ENGAGEMENT"];
  if (!allowed.includes(objective)) throw new Error(`Objective must be one of ${allowed.join(", ")}`);
  const j = await graph(cfg, "POST", `${acct(cfg)}/campaigns`, { name: name.slice(0, 200), objective, status: "PAUSED", special_ad_categories: "[]" });
  return j.id as string;
}
