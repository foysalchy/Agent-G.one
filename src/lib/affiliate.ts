/**
 * Amazon affiliate publishing. Agents write the text; this file decides what may go on the owner's shop:
 * only products that really came out of an Amazon search, links built here with the owner's tag, no prices,
 * ratings or made-up testing, the disclosure always attached, no product twice, a daily limit.
 */
import { db } from "./db";
import { saveHumanTask } from "./humanTasks";
import { marketSearch } from "./market";
import { amountsIn } from "./price";
import { getSecrets, type AccessEntry } from "./secrets";
import { publicPage, siteSession, type SiteStep } from "./access";

export const DISCLOSURE = "As an Amazon Associate I earn from qualifying purchases.";
export const DEFAULT_PER_DAY = 3;
const MAX_ARTICLES_PER_DAY = 1;
const MAX_ATTEMPTS = 3;

export const TAG_FORMAT = /^[a-z0-9][a-z0-9-]{0,60}-\d{2}$/i;
export const isAffiliate = (a: { name: string; role: string }) => /affiliate/i.test(`${a.name} ${a.role}`);

export const affiliateUrl = (asin: string, tag: string) => `https://www.amazon.com/dp/${asin}?tag=${encodeURIComponent(tag)}`;
const button = (url: string) => `<a href="${url}" rel="sponsored nofollow noopener" target="_blank">Check price on Amazon</a>`;

const FORBIDDEN: [RegExp, string][] = [
  [/★|⭐|\b[0-5](?:\.\d)?\s*(?:\/\s*5\b|out of (?:5|five)\b|-?\s*stars?\b)|\b(?:five|four)[- ]stars?\b/i, "a star rating"],
  [/\b[\d,]{2,}\+?\s+(?:[a-z]+\s+)?(?:reviews?|ratings?)\b|\bthousands of (?:reviews|ratings)\b|\bbest[- ]?seller\b/i, "review counts or best-seller claims"],
  [/\b(?:we|i)(?:'ve| have)?\s+(?:personally\s+)?(?:tested|tried|used|owned|reviewed)\b|\bin (?:our|my) (?:tests?|testing|experience)\b|\bhands[- ]on\b|\bour (?:test|lab)\b/i, "a claim that someone tested or used it"],
  [/\b\d{1,2}\s*%\s*off\b|\b(?:lowest|best) price\b|\bon sale\b|\bdiscount(?:ed)?\b|\blimited[- ]time\b|\bfree shipping\b/i, "a price, discount or shipping claim"],
  [/(?:media|images)-amazon\.com|ssl-images-amazon/i, "an Amazon image"],
  [/amzn\.to|amazon\.[a-z.]{2,6}\/|[?&]tag=/i, "a link you wrote yourself (use {{link}} or {{button:ASIN}})"],
];

/** Everything wrong with a text that would go on the shop. */
export function textProblems(text: string) {
  const out: string[] = [];
  const money = amountsIn(text);
  if (money.length) out.push(`an amount of money (${money.slice(0, 3).join(", ")})`);
  for (const [re, what] of FORBIDDEN) if (re.test(text)) out.push(what);
  return out;
}

/** Plain content markup only. */
export function htmlProblems(html: string) {
  const out: string[] = [];
  if (/<\s*(?:script|iframe|object|embed|form|input|img|video|style|link|meta)\b/i.test(html)) out.push("tags that are not allowed (script, iframe, img, form, style…)");
  if (/\son[a-z]+\s*=|javascript:/i.test(html)) out.push("script attributes");
  return out;
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

export const asinIn = (s: string) => /(?:\/dp\/|\/gp\/product\/|^)([A-Z0-9]{10})(?=[/?]|$)/.exec(s.trim())?.[1];

/** Real Amazon.com listings. Each one is remembered: only a product seen here can be published. */
export async function amazonSearch(projectId: string, serpKey: string, query: string) {
  const offers = await marketSearch(serpKey, "amazon", query);
  const rows: string[] = [];
  for (const o of offers) {
    const asin = o.asin ?? asinIn(o.url);
    if (!asin) continue;
    const item = await db.affiliateItem.upsert({ where: { projectId_key: { projectId, key: asin } }, create: { projectId, key: asin, title: o.title }, update: {} });
    rows.push(`${asin} | ${o.title} | rating ${o.rating ?? "?"} from ${o.reviews ?? "?"} reviews${o.sold ? ` | ${o.sold}` : ""}${item.status !== "FOUND" ? ` | ALREADY ${item.status} on the shop, skip` : ""}`);
  }
  if (!rows.length) return "No usable listings for that search.";
  return `${rows.join("\n")}\n\nRatings and review counts are only for choosing. NEVER write them, or any price, on the shop.`;
}

export async function affiliateList(projectId: string) {
  const items = await db.affiliateItem.findMany({ where: { projectId, status: { not: "FOUND" } }, orderBy: { updatedAt: "desc" }, take: 60 });
  return items.map((i) => `${i.status} | ${i.kind} | ${i.key} | ${i.title} | ${i.url || "(page address not checked yet)"}${i.note ? ` | ${i.note}` : ""}`).join("\n") || "(nothing published yet)";
}

export interface PublishInput {
  kind: "PRODUCT" | "ARTICLE";
  asins: string[];
  title: string;
  body: string;
  format: "html" | "text";
  seoTitle: string;
  metaDescription: string;
  steps: SiteStep[];
}

export function readInput(raw: Record<string, unknown>): PublishInput {
  const text = (k: string, max: number) => String(raw[k] ?? "").trim().slice(0, max);
  return {
    kind: String(raw.kind ?? "").toLowerCase() === "article" ? "ARTICLE" : "PRODUCT",
    asins: [...new Set((Array.isArray(raw.asins) ? raw.asins : []).map((a) => String(a).trim().toUpperCase()).filter(Boolean))].slice(0, 12),
    title: text("title", 200),
    body: text("body", 30_000),
    format: raw.format === "text" ? "text" : "html",
    seoTitle: text("seoTitle", 70),
    metaDescription: text("metaDescription", 170),
    steps: Array.isArray(raw.steps) ? (raw.steps as SiteStep[]).slice(0, 40) : [],
  };
}

const PLACEHOLDER = /\{\{(title|body|link|seo_title|meta)\}\}/g;

/** Checks a publish request and returns the steps with the approved text filled in. */
export function prepare(input: PublishInput, tag: string): { ok: false; error: string } | { ok: true; steps: SiteStep[] } {
  const no = (error: string) => ({ ok: false as const, error });
  if (!input.title || !input.body) return no("title and body are required");
  if (!input.asins.length) return no("give the ASIN(s) this page is about, from amazon_search");
  if (input.kind === "PRODUCT" && input.asins.length !== 1) return no("a product page is about exactly one ASIN");
  if (input.body.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length < (input.kind === "ARTICLE" ? 300 : 80))
    return no(`the text is too thin: write at least ${input.kind === "ARTICLE" ? 300 : 80} useful words`);
  const inline = [...input.body.matchAll(/\{\{button:([A-Z0-9]{10})\}\}/g)].map((m) => m[1]);
  const stray = inline.find((a) => !input.asins.includes(a));
  if (stray) return no(`{{button:${stray}}} is not in asins`);
  const written = [input.title, input.body.replace(/\{\{button:[A-Z0-9]{10}\}\}/g, ""), input.seoTitle, input.metaDescription].join("\n");
  const problems = [...textProblems(written), ...(input.format === "html" ? htmlProblems(input.body) : /<[a-z]/i.test(input.body) ? ["HTML tags in a plain-text body"] : [])];
  if (problems.length) return no(`remove ${problems.join("; ")}`);

  const url = (asin: string) => affiliateUrl(asin, tag);
  const link = (asin: string) => (input.format === "html" ? button(url(asin)) : `Check price on Amazon: ${url(asin)}`);
  let body = input.body.replace(/\{\{button:([A-Z0-9]{10})\}\}/g, (_, a: string) => link(a));
  const missing = input.asins.filter((a) => !inline.includes(a));
  const tail = [...missing.map(link), DISCLOSURE];
  body += input.format === "html" ? tail.map((t) => `\n<p>${t === DISCLOSURE ? `<small>${escape(t)}</small>` : t}</p>`).join("") : tail.map((t) => `\n\n${t}`).join("");

  const values: Record<string, string> = { title: input.title, body, link: url(input.asins[0]), seo_title: input.seoTitle || input.title.slice(0, 60), meta: input.metaDescription };
  if (!input.steps.some((s) => s.action === "fill" && String(s.value ?? "").includes("{{body}}"))) return no('one step must fill the description/content field with "{{body}}"');
  const steps: SiteStep[] = [];
  for (const s of input.steps) {
    if (s.action !== "fill") {
      steps.push(s);
      continue;
    }
    const raw = String(s.value ?? "");
    const literal = raw.replace(PLACEHOLDER, "");
    if (/\{\{/.test(literal)) return no(`unknown placeholder in "${raw.slice(0, 60)}". Use {{title}}, {{body}}, {{link}}, {{seo_title}} or {{meta}}`);
    const bad = textProblems(literal);
    if (bad.length) return no(`a field value contains ${bad.join("; ")}`);
    if (literal.split(/\s+/).filter(Boolean).length > 12) return no("long text must go through title/body/seoTitle/metaDescription, not directly into a step");
    steps.push({ ...s, value: raw.replace(PLACEHOLDER, (_, k: string) => values[k]) });
  }
  return { ok: true, steps };
}

export async function publish(
  projectId: string,
  entry: AccessEntry,
  input: PublishInput,
  dirs: { shots: string; files: string },
  approve: (details: string) => Promise<{ ok: boolean; note: string }>,
): Promise<{ report: string; shot?: string; page?: string }> {
  const s = await getSecrets(projectId);
  if (!s.amazonTag) return { report: "Error: no Amazon associate tag yet. Add a human_task asking the Chairman to save it in Settings → Connections." };
  const ready = prepare(input, s.amazonTag);
  if (!ready.ok) return { report: `Not published: ${ready.error}.` };

  const known = await db.affiliateItem.findMany({ where: { projectId, key: { in: input.asins } } });
  const unknown = input.asins.filter((a) => !known.some((k) => k.key === a));
  if (unknown.length) return { report: `Not published: ${unknown.join(", ")} did not come from amazon_search. Search for it first.` };

  const key = input.kind === "PRODUCT" ? input.asins[0] : `article:${slug(input.title)}`;
  const old = await db.affiliateItem.findUnique({ where: { projectId_key: { projectId, key } } });
  if (old && old.status !== "FOUND") return { report: `Not published: this ${input.kind.toLowerCase()} is already ${old.status} (${old.url || old.title}). Choose another.` };

  const limit = input.kind === "PRODUCT" ? (s.affiliatePerDay ?? DEFAULT_PER_DAY) : MAX_ARTICLES_PER_DAY;
  const today = await db.affiliateItem.count({ where: { projectId, kind: input.kind, sentAt: { gte: new Date(Date.now() - 86_400_000) } } });
  if (today >= limit) return { report: `Not published: the limit of ${limit} ${input.kind.toLowerCase()} page(s) in 24 hours is reached. Stop publishing now.` };

  if (!entry.affiliate) {
    const g = await approve(`${input.kind} "${input.title}" (${input.asins.join(", ")})\n${input.body.replace(/<[^>]+>/g, " ").slice(0, 900)}`);
    if (!g.ok) return { report: `Not published: ${g.note}` };
  }

  const item = await db.affiliateItem.upsert({ where: { projectId_key: { projectId, key } }, create: { projectId, key, kind: input.kind, title: input.title }, update: { kind: input.kind, title: input.title } });
  const r = await siteSession(entry, ready.steps, dirs.shots, { guard: true, stopOnFail: true, filesRoot: dirs.files });
  if (r.failed || r.stepFailed) {
    const attempts = item.attempts + 1;
    const why = r.failed ? "login failed" : "a form step failed";
    const gaveUp = attempts >= MAX_ATTEMPTS;
    await db.affiliateItem.update({ where: { id: item.id }, data: { attempts, status: gaveUp ? "FAILED" : "FOUND", note: why } });
    if (gaveUp || r.failed)
      await saveHumanTask(projectId, { title: `Affiliate publishing is not working on ${entry.label}`, details: `${why} while publishing "${input.title}".\n\n${r.report.slice(0, 2500)}\n\nCheck the login and the instructions in Settings → Website access.`, priority: "HIGH", by: "Affiliate team" });
    return { report: `Not published (${why}); the remaining steps were skipped.\n${r.report}`, shot: r.shot, page: r.page };
  }
  await db.affiliateItem.update({ where: { id: item.id }, data: { status: "SENT", sentAt: new Date(), note: "" } });
  return { report: `Form sent. Now find the PUBLIC page of this ${input.kind.toLowerCase()} and call affiliate_verify with key "${key}" and that address.\n${r.report}`, shot: r.shot, page: r.page };
}

/** Opens the public page and makes sure the link and the disclosure are really on it. */
export async function verify(projectId: string, entry: AccessEntry, key: string, url: string) {
  const item = await db.affiliateItem.findUnique({ where: { projectId_key: { projectId, key } } });
  if (!item || item.status === "FOUND") return "Error: nothing was sent to the shop under that key (see affiliate_list).";
  const tag = (await getSecrets(projectId)).amazonTag ?? "";
  const page = await publicPage(entry, url);
  const asins = item.kind === "PRODUCT" ? [item.key] : [];
  const linked = page.links.filter((l) => /amazon\.com\/dp\//i.test(l) && l.includes(`tag=${encodeURIComponent(tag)}`));
  const missing = [
    page.status >= 400 && `the page answers HTTP ${page.status}`,
    (!linked.length || asins.some((a) => !linked.some((l) => l.includes(`/dp/${a}`)))) && "the Amazon link with our tag",
    !page.text.toLowerCase().includes("as an amazon associate") && "the affiliate disclosure",
  ].filter(Boolean);
  if (missing.length) {
    const note = `check failed: ${missing.join(", ")}`;
    await db.affiliateItem.update({ where: { id: item.id }, data: { status: "FAILED", url: url.slice(0, 500), note } });
    await saveHumanTask(projectId, { title: `Check this affiliate page: ${item.title}`, details: `${url}\nProblem: ${missing.join(", ")}.\nFix or remove the page on your shop.`, priority: "HIGH", by: "Affiliate team" });
    return `NOT verified: ${note}. It was put on the Chairman's list. If the address was wrong, call affiliate_verify again with the right one.`;
  }
  await db.affiliateItem.update({ where: { id: item.id }, data: { status: "PUBLISHED", url: url.slice(0, 500), note: "" } });
  return "Verified: the page is public, with the affiliate link and the disclosure.";
}
