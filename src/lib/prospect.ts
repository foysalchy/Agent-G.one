import dns from "node:dns/promises";
import { htmlToText, probe } from "./web";

let lastOsm = 0;

/** Free business search on OpenStreetMap (Nominatim). No key; coverage varies by country. Rate limited to ~1 req/s. */
export async function osmSearch(query: string) {
  const wait = lastOsm + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastOsm = Date.now();
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&extratags=1&addressdetails=0&limit=20&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "AigentG-prospecting/1.0", accept: "application/json" } });
  if (!res.ok) throw new Error(`OpenStreetMap search failed (${res.status})`);
  const rows = (await res.json()) as { name?: string; display_name: string; type: string; osm_type: string; osm_id: number; extratags?: Record<string, string> }[];
  return rows
    .filter((r) => r.name)
    .map((r) => {
      const t = r.extratags ?? {};
      return {
        name: r.name!,
        address: r.display_name,
        phone: t.phone ?? t["contact:phone"] ?? "",
        website: t.website ?? t["contact:website"] ?? "",
        email: t.email ?? t["contact:email"] ?? "",
        kind: r.type,
        osmUrl: `https://www.openstreetmap.org/${r.osm_type}/${r.osm_id}`,
      };
    });
}

const SKIP_EMAIL = /(^|[._-])(noreply|no-reply|donotreply)|@(example|sentry|wixpress|domain)\.|\.(png|jpe?g|gif|svg|webp|css|js)$/i;
const TITLE = "Owner|Co-?Founder|Founder|CEO|Managing Director|Director|Principal|President|Proprietor|General Manager|Manager|Partner|Dr\.?";
const NAME = "[A-Z][a-z]{1,15}(?:\s[A-Z]\.?)?(?:\s[A-Z][a-z]{1,20}){1,2}";

export type Contacts = { pages: string[]; emails: string[]; people: { name: string; title: string }[]; phones: string[] };

/** Reads the company's OWN pages (home, contact, about, team) for emails and named decision makers. No model calls. */
export async function findContacts(site: string): Promise<Contacts> {
  const base = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`);
  const paths = ["/", "/contact", "/contact-us", "/about", "/about-us", "/team"];
  const emails = new Set<string>();
  const phones = new Set<string>();
  const people = new Map<string, string>();
  const pages: string[] = [];
  let fetched = 0;
  for (const p of paths) {
    if (fetched >= 4) break;
    const r = await probe(new URL(p, base).toString());
    if (!r.ok || !r.html) continue;
    fetched++;
    pages.push(r.finalUrl);
    for (const m of r.html.matchAll(/mailto:([^"'?<>\s]+)/gi)) emails.add(decodeURIComponent(m[1]).toLowerCase());
    const text = htmlToText(r.html);
    for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) emails.add(m[0].toLowerCase());
    for (const m of text.matchAll(/(?:\+?\d[\d\s().-]{7,16}\d)/g)) if (phones.size < 3) phones.add(m[0].trim());
    for (const m of text.matchAll(new RegExp(`(${NAME})\s*[,|–—:-]\s*(${TITLE})\b`, "g"))) people.set(m[1], m[2]);
    for (const m of text.matchAll(new RegExp(`\b(${TITLE})\s*[:–—-]\s*(${NAME})`, "g"))) people.set(m[2], m[1]);
  }
  const clean = [...emails].filter((e) => !SKIP_EMAIL.test(e) && e.length < 80).slice(0, 8);
  return { pages, emails: clean, people: [...people].slice(0, 2).map(([name, title]) => ({ name, title })), phones: [...phones] };
}

/** true = accepts mail, false = no mail servers, null = domain does not exist. Falls back to DNS-over-HTTPS when the local resolver is unusable. */
async function mailServers(domain: string): Promise<boolean | null> {
  try {
    const mx = await dns.resolveMx(domain);
    return mx.some((m) => m.exchange && m.exchange !== ".");
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "ENOTFOUND") return null;
    if (code === "ENODATA") return false;
  }
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(8000) });
    const j = (await res.json()) as { Status: number; Answer?: { type: number; data: string }[] };
    if (j.Status === 3) return null;
    return (j.Answer ?? []).some((r) => r.type === 15 && !/^\d+ \.?$/.test(r.data.trim()));
  } catch {
    return false;
  }
}

const ROLE_LOCAL = /^(info|contact|hello|hi|sales|admin|office|support|enquiries|enquiry|mail|team|help|service|booking|reception)$/i;
const DISPOSABLE = /@(mailinator|guerrillamail|10minutemail|tempmail|yopmail|trashmail)\./i;
export type EmailStatus = "verified" | "risky" | "guess" | "invalid";

/** Agents sometimes paste an address as "mailto:x@y" or "http://x@y": keep only the address. */
export const cleanEmail = (email: string) => email.trim().toLowerCase().replace(/^(mailto:|https?:\/\/)+/, "").replace(/[/?#].*$/, "");

/** Layered, model-free check. verified = found on the company's own site + domain accepts mail; guess = pattern-made. */
export async function verifyEmail(email: string, foundOnSite: boolean) {
  const e = cleanEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return { status: "invalid" as EmailStatus, reason: "bad syntax" };
  if (DISPOSABLE.test(e)) return { status: "invalid" as EmailStatus, reason: "disposable domain" };
  const domain = e.split("@")[1];
  const mx = await mailServers(domain);
  if (mx === null) return { status: "invalid" as EmailStatus, reason: "domain does not exist" };
  if (!mx) return { status: "invalid" as EmailStatus, reason: "domain has no mail server" };
  const role = ROLE_LOCAL.test(e.split("@")[0]);
  if (!foundOnSite) return { status: "guess" as EmailStatus, reason: "pattern guess, not seen on the company's site" };
  return role ? { status: "risky" as EmailStatus, reason: "shared/role mailbox (info@, contact@…) found on the site" } : { status: "verified" as EmailStatus, reason: "personal address found on the company's own site; domain accepts mail" };
}

const BANNED = /\b(act now|100% free|risk[- ]free|click here|limited time|no obligation|winner|congratulations|earn \$|make money|urgent|dear (sir|madam|friend))\b/i;

/** Model-free gate before any outreach leaves: returns a list of problems (empty = ok). */
export function preSendCheck(subject: string, body: string, senderDomain: string, promise = "") {
  const problems: string[] = [];
  if (!subject.trim()) problems.push("empty subject");
  if (subject.length > 90) problems.push("subject longer than 90 characters");
  if (subject.length > 6 && subject === subject.toUpperCase()) problems.push("subject is ALL CAPS");
  if (/^(re|fwd?):/i.test(subject.trim())) problems.push("fake RE:/FWD: subject");
  if (/\{\{[^}]*\}\}|\[[A-Z][A-Za-z _]{2,}\]|\{[A-Za-z_ ]{2,}\}|<[A-Z][A-Za-z ]{2,}>/.test(subject + body)) problems.push("unfilled merge tag/placeholder (e.g. {{name}} or [Company])");
  const m = (subject + " " + body).match(BANNED);
  if (m) problems.push(`spammy phrase "${m[0]}"`);
  // a guarantee is a promise of the company: only one the Chairman wrote down may be mailed
  if (/\bguarantee/i.test(subject + " " + body) && !/guarant|gar[ae]nt/i.test(promise)) problems.push("guarantee that is not in the company profile");
  const words = body.trim().split(/\s+/).length;
  if (words > 180) problems.push(`too long (${words} words; keep under 180)`);
  const links = body.match(/https?:\/\/[^\s)>"']+/gi) ?? [];
  if (links.length > 1) problems.push("more than one link");
  for (const l of links) {
    try {
      const h = new URL(l).hostname.replace(/^www\./, "");
      if (senderDomain && h !== senderDomain && !h.endsWith("." + senderDomain)) problems.push(`link to a domain that is not yours (${h})`);
    } catch {
      problems.push("malformed link");
    }
  }
  if (/\b(sellbird|system prompt|as an ai|language model|delegate_task|tool_use)\b/i.test(body)) problems.push("mentions internal/AI-system wording");
  return problems;
}
