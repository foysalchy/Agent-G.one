type Lighthouse = {
  categories?: Record<string, { score: number | null }>;
  audits?: Record<string, { title: string; score: number | null; displayValue?: string; scoreDisplayMode?: string }>;
};

/** Real Google PageSpeed (Lighthouse) result for a public page, mobile. */
export async function pageSpeed(url: string, key: string) {
  const target = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const q = new URLSearchParams({ url: target, strategy: "mobile" });
  for (const c of ["performance", "accessibility", "best-practices", "seo"]) q.append("category", c);
  const base = process.env.PAGESPEED_BASE || "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
  const res = await fetch(`${base}?${q}`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(120_000) });
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string }; lighthouseResult?: Lighthouse; loadingExperience?: { overall_category?: string } };
  if (!res.ok || !data.lighthouseResult) throw new Error(`PageSpeed could not test the page: ${(data.error?.message ?? `HTTP ${res.status}`).replaceAll(key, "***").slice(0, 200)}. Do not state any score.`);
  const { categories = {}, audits = {} } = data.lighthouseResult;
  const score = (id: string) => (typeof categories[id]?.score === "number" ? Math.round(categories[id].score! * 100) : "n/a");
  const metric = (id: string) => audits[id]?.displayValue ?? "n/a";
  const weak = Object.values(audits)
    .filter((a) => a.score !== null && a.score < 0.9 && !["informative", "notApplicable", "manual"].includes(a.scoreDisplayMode ?? ""))
    .sort((a, b) => a.score! - b.score!)
    .slice(0, 10)
    .map((a) => `- ${a.title}${a.displayValue ? ` (${a.displayValue})` : ""}`);
  return [
    `Google PageSpeed, mobile, ${target}`,
    `Performance ${score("performance")} | Accessibility ${score("accessibility")} | Best Practices ${score("best-practices")} | SEO ${score("seo")} (out of 100)`,
    `Lab: LCP ${metric("largest-contentful-paint")} | CLS ${metric("cumulative-layout-shift")} | Total blocking time ${metric("total-blocking-time")}`,
    `Real visitors' Core Web Vitals: ${data.loadingExperience?.overall_category ?? "no data"}`,
    weak.length ? `Weak points:\n${weak.join("\n")}` : "No weak points found.",
  ].join("\n");
}
