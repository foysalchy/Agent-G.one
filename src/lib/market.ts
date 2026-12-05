/** Price research from official/paid data APIs. Marketplaces block scrapers, so we never scrape or work around their bot checks. */

// Overridable only so tests can point at a local mock.
const SERP = () => process.env.SERPAPI_BASE || "https://serpapi.com/search.json";
const CJ = () => process.env.CJ_API_BASE || "https://developers.cjdropshipping.com/api2.0/v1";

export type Offer = { title: string; price: number; rating?: number; reviews?: number; sold?: string; seller?: string; url: string; asin?: string };
export type Market = "amazon" | "walmart" | "google_shopping";
export const MARKETS: Market[] = ["amazon", "walmart", "google_shopping"];

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

async function json(url: string, init?: RequestInit): Promise<Raw> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });
  const body = (await res.json().catch(() => null)) as Raw | null;
  if (!res.ok || !body) throw new Error(str(body?.error) || str(body?.message) || `HTTP ${res.status}`);
  return body;
}

export async function marketSearch(key: string, market: Market, query: string): Promise<Offer[]> {
  const q = new URLSearchParams({ engine: market, api_key: key });
  q.set(market === "amazon" ? "k" : market === "walmart" ? "query" : "q", query);
  const body = await json(`${SERP()}?${q}`);
  if (body.error) {
    if (/hasn't returned any results/i.test(str(body.error))) return [];
    throw new Error(str(body.error));
  }
  const rows = ((market === "google_shopping" ? body.shopping_results : body.organic_results) as Raw[] | undefined) ?? [];
  const out: Offer[] = [];
  for (const r of rows) {
    if (r.sponsored === true) continue;
    const price = market === "walmart" ? num((r.primary_offer as Raw | undefined)?.offer_price) : num(r.extracted_price);
    if (!price) continue;
    out.push({
      title: str(r.title).slice(0, 140),
      price,
      rating: num(r.rating),
      reviews: num(r.reviews),
      sold: str(r.bought_last_month) || undefined,
      asin: /^[A-Z0-9]{10}$/.test(str(r.asin)) ? str(r.asin) : undefined,
      seller: str(r.seller_name) || str(r.source) || undefined,
      url: str(r.link_clean) || str(r.link) || str(r.product_page_url) || str(r.product_link),
    });
    if (out.length >= 8) break;
  }
  return out;
}

export function priceStats(offers: Offer[]) {
  const p = offers.map((o) => o.price).sort((a, b) => a - b);
  if (!p.length) return null;
  const mid = Math.floor(p.length / 2);
  return { count: p.length, min: p[0], median: p.length % 2 ? p[mid] : Math.round(((p[mid - 1] + p[mid]) / 2) * 100) / 100, max: p[p.length - 1] };
}

// CJ allows one auth call per second and its tokens live for months, so keep them in memory.
const tokens = new Map<string, { token: string; at: number }>();

async function cjToken(apiKey: string) {
  const hit = tokens.get(apiKey);
  if (hit && Date.now() - hit.at < 12 * 3_600_000) return hit.token;
  const body = await json(`${CJ()}/authentication/getAccessToken`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ apiKey }) });
  const token = str((body.data as Raw | undefined)?.accessToken);
  if (!token) throw new Error(`CJdropshipping rejected the API key: ${str(body.message) || "no token returned"}`);
  tokens.set(apiKey, { token, at: Date.now() });
  return token;
}

export type Supply = { id: string; name: string; price: string; stock?: number; listed?: number; delivery?: string };

export async function cjSearch(apiKey: string, query: string): Promise<Supply[]> {
  const body = await json(`${CJ()}/product/listV2?${new URLSearchParams({ keyWord: query, page: "1", size: "10" })}`, { headers: { "CJ-Access-Token": await cjToken(apiKey) } });
  if (body.result === false || (body.code && body.code !== 200)) throw new Error(`CJdropshipping: ${str(body.message) || "request failed"}`);
  const content = ((body.data as Raw | undefined)?.content as Raw[] | undefined) ?? [];
  return content
    .flatMap((c) => (c.productList as Raw[] | undefined) ?? [])
    .slice(0, 10)
    .map((p) => ({
      id: str(p.id),
      name: str(p.nameEn).slice(0, 140),
      price: String(p.nowPrice || p.sellPrice || "?"),
      stock: num(p.warehouseInventoryNum),
      listed: num(p.listedNum),
      delivery: p.deliveryCycle ? String(p.deliveryCycle) : undefined,
    }));
}

export type MarginInput = {
  cost: number; // supplier unit price
  shipping: number; // supplier -> customer
  price: number; // our selling price
  feePercent?: number; // payment or marketplace fee
  feeFixed?: number;
  adCost?: number; // expected ad spend per sale
  returnsPercent?: number; // share of revenue lost to refunds
};

export const MARGINS_HEADER = "date,product,supplier,supplier_url,cost,shipping,landed_cost,amazon_price,walmart_price,our_price,fees,returns_allowance,ad_cost,profit,margin_percent,breakeven_ad_cost,verdict,verified,notes\n";

/** One quoted CSV row; text that a spreadsheet would run as a formula (it may come from web pages) is defused. */
export function csvLine(values: unknown[]) {
  return (
    values
      .map((v) => {
        const t = String(v ?? "").replace(/[\r\n]+/g, " ");
        const safe = typeof v === "string" && /^[=+\-@\t]/.test(t) ? `'${t}` : t;
        return `"${safe.replace(/"/g, '""')}"`;
      })
      .join(",") + "\n"
  );
}

/** The arithmetic is done here, never by the model. */
export function margin(m: MarginInput) {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const fees = r2((m.price * (m.feePercent ?? 2.9)) / 100 + (m.feeFixed ?? 0.3));
  const returns = r2((m.price * (m.returnsPercent ?? 5)) / 100);
  const landed = r2(m.cost + m.shipping);
  const beforeAds = r2(m.price - landed - fees - returns);
  const profit = r2(beforeAds - (m.adCost ?? 0));
  const marginPercent = r2((profit / m.price) * 100);
  return {
    landed,
    fees,
    returns,
    breakEvenAdCost: beforeAds,
    profit,
    marginPercent,
    roiPercent: landed > 0 ? r2((profit / landed) * 100) : 0,
    verdict: profit <= 0 ? "LOSS" : marginPercent < 15 ? "THIN" : marginPercent < 30 ? "OK" : "GOOD",
  };
}
