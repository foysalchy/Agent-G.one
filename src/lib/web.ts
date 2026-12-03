import dns from "node:dns/promises";
import net from "node:net";

const MAX_BYTES = 1_000_000;

function isPrivate(ip: string) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
}

/** Only public http(s) hosts: agents must not reach localhost or the internal network. */
export async function assertPublic(u: URL) {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http(s) URLs are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) throw new Error("Private address blocked");
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (addrs.some((a) => isPrivate(a.address))) throw new Error("Private address blocked");
}

function decode(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

export function htmlToText(html: string) {
  return decode(
    html
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|div|h[1-6]|li|tr|br)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n")
      .trim(),
  );
}

export type Page = { kind: "page" | "search"; url: string; title: string; text: string };

async function get(url: string): Promise<{ body: string; finalUrl: string }> {
  let current = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(current);
    const res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; AigentG-agent/1.0)", accept: "text/html,*/*" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, current);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer()).subarray(0, MAX_BYTES);
    return { body: buf.toString("utf8"), finalUrl: current.toString() };
  }
  throw new Error("Too many redirects");
}

export async function openUrl(url: string): Promise<Page> {
  const { body, finalUrl } = await get(url);
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1]?.trim() ?? finalUrl);
  return { kind: "page", url: finalUrl, title, text: htmlToText(body).slice(0, 12_000) };
}

export async function searchWeb(query: string): Promise<Page> {
  const { body } = await get(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`);
  const results: string[] = [];
  const re = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) && results.length < 8) {
    let href = decode(m[1]);
    const real = /[?&]uddg=([^&]+)/.exec(href)?.[1];
    if (real) href = decodeURIComponent(real);
    results.push(`${results.length + 1}. ${htmlToText(m[2])}\n   ${href}\n   ${htmlToText(m[3])}`);
  }
  return { kind: "search", url: `search: ${query}`, title: `Search — ${query}`, text: results.join("\n\n") || "(no results)" };
}

export type Probe = { ok: boolean; status: number; ms: number; finalUrl: string; https: boolean; error?: string; html: string };

/** Fetches a site once and reports status/timing; never throws. Used to judge whether a business website is broken or outdated. */
export async function probe(url: string): Promise<Probe> {
  const t0 = Date.now();
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    let current = u;
    for (let hop = 0; hop < 4; hop++) {
      await assertPublic(current);
      const res = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; AigentG-agent/1.0)", accept: "text/html,*/*" },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        current = new URL(res.headers.get("location")!, current);
        continue;
      }
      const html = Buffer.from(await res.arrayBuffer()).subarray(0, MAX_BYTES).toString("utf8");
      return { ok: res.status < 400, status: res.status, ms: Date.now() - t0, finalUrl: current.toString(), https: current.protocol === "https:", html };
    }
    return { ok: false, status: 0, ms: Date.now() - t0, finalUrl: current.toString(), https: false, error: "Too many redirects", html: "" };
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    return { ok: false, status: 0, ms: Date.now() - t0, finalUrl: url, https: false, error: err.cause?.code ?? err.message, html: "" };
  }
}

/** Plain-language audit of a business website. */
export async function auditWebsite(url: string) {
  const p = await probe(url);
  const issues: string[] = [];
  if (!p.ok) issues.push(p.status ? `Site returns HTTP ${p.status}` : `Site unreachable (${p.error})`);
  const h = p.html;
  if (p.ok) {
    if (!p.https) issues.push("Not served over HTTPS");
    if (p.ms > 4000) issues.push(`Slow response (${p.ms} ms)`);
    if (!/<meta[^>]+name=["']?viewport["']?/i.test(h)) issues.push("No mobile viewport meta tag (likely not mobile friendly)");
    if (!/<title[^>]*>\s*\S/i.test(h)) issues.push("Missing page title (SEO)");
    if (!/<meta[^>]+name=["']?description["']?/i.test(h)) issues.push("Missing meta description (SEO)");
    if (!/<h1[\s>]/i.test(h)) issues.push("No H1 heading (SEO)");
    const years = [...h.matchAll(/(?:©|&copy;|copyright)[^0-9]{0,20}((?:19|20)\d{2})/gi)].map((m) => Number(m[1]));
    const latest = years.length ? Math.max(...years) : 0;
    if (latest && latest < new Date().getFullYear() - 2) issues.push(`Footer copyright says ${latest} (looks abandoned/outdated)`);
    if (/<table[^>]+width=|<font[\s>]|<marquee|flash/i.test(h)) issues.push("Uses legacy HTML (tables/font/marquee/flash) — very old design");
    if (/wp-content\/plugins/.test(h) && /generator" content="WordPress ([0-4]\.|5\.[0-5])/i.test(h)) issues.push("Old WordPress version");
  }
  const verdict = !p.ok ? "BROKEN" : issues.length >= 3 ? "OUTDATED" : issues.length ? "MINOR_ISSUES" : "HEALTHY";
  return { verdict, status: p.status, ms: p.ms, finalUrl: p.finalUrl, issues };
}
