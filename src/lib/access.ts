/* eslint-disable @typescript-eslint/no-explicit-any */
import path from "node:path";
import fs from "node:fs/promises";
import { Readable, Writable } from "node:stream";
import { SignJWT, importPKCS8 } from "jose";
import { Client as FtpClient } from "basic-ftp";
import SftpClient from "ssh2-sftp-client";
import type { Page } from "playwright-core";
import { launch } from "./qa";
import type { AccessEntry } from "./secrets";

/** Removes every stored secret from text before it can reach a model or the activity feed. */
export function redact(text: string, entries: AccessEntry[]) {
  let out = text;
  for (const e of entries) {
    const bits = [e.secret];
    try {
      const j = JSON.parse(e.secret);
      if (j.private_key) bits.push(j.private_key, String(j.private_key).replace(/\\n/g, "\n"));
    } catch {}
    for (const b of bits) if (b && b.length >= 4) out = out.split(b).join("***");
  }
  return out;
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "\n…(truncated)" : s);

// ---------- WordPress REST (application password) ----------

export async function wpRequest(e: AccessEntry, method: string, apiPath: string, body?: unknown) {
  if (!/^\/wp-json\/[\w\-./?=&%,[\]+:]*$/.test(apiPath) || apiPath.includes("..")) throw new Error("Path must be a /wp-json/... REST path");
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) throw new Error("Bad method");
  const origin = new URL(/^https?:\/\//i.test(e.url) ? e.url : `https://${e.url}`).origin;
  const res = await fetch(origin + apiPath, {
    method,
    redirect: "manual",
    signal: AbortSignal.timeout(25_000),
    headers: {
      authorization: `Basic ${Buffer.from(`${e.username}:${e.secret}`).toString("base64")}`,
      accept: "application/json",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, text: cut(redact(text, [e]), 12_000) };
}

// ---------- Google Search Console (service account) ----------

const TOKEN_URL = () => process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
const GSC_BASE = () => process.env.GSC_API_BASE || "https://www.googleapis.com/webmasters/v3";

async function googleToken(e: AccessEntry) {
  let key: { client_email: string; private_key: string };
  try {
    key = JSON.parse(e.secret);
  } catch {
    throw new Error("The stored secret is not a valid service-account JSON file");
  }
  if (!key.client_email || !key.private_key) throw new Error("Service-account JSON must contain client_email and private_key");
  const pk = await importPKCS8(key.private_key.replace(/\\n/g, "\n"), "RS256");
  const jwt = await new SignJWT({ scope: "https://www.googleapis.com/auth/webmasters.readonly" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(key.client_email)
    .setAudience(TOKEN_URL())
    .setIssuedAt()
    .setExpirationTime("55m")
    .sign(pk);
  const res = await fetch(TOKEN_URL(), {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  const j = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || !j.access_token) throw new Error(`Google auth failed: ${j.error_description ?? j.error ?? res.status}`);
  return j.access_token as string;
}

export async function gscQuery(e: AccessEntry, days: number, dimension: string, siteOverride?: string) {
  if (!["query", "page", "country", "device", "date"].includes(dimension)) throw new Error("dimension must be query, page, country, device or date");
  const site = e.siteUrl || siteOverride;
  if (!site) throw new Error("This access entry has no Search Console property (siteUrl)");
  const token = await googleToken(e);
  const end = new Date(Date.now() - 2 * 86400000); // GSC data lags ~2 days
  const start = new Date(end.getTime() - (Math.min(Math.max(days, 1), 90) - 1) * 86400000);
  const f = (d: Date) => d.toISOString().slice(0, 10);
  const res = await fetch(`${GSC_BASE()}/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ startDate: f(start), endDate: f(end), dimensions: [dimension], rowLimit: 25 }),
  });
  const j = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`Search Console: ${j.error?.message ?? res.status}`);
  const rows = (j.rows ?? []) as { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }[];
  return { period: `${f(start)} to ${f(end)}`, rows };
}

// ---------- FTP / SFTP ----------

export interface ServerOps {
  list(dir: string): Promise<string[]>;
  read(p: string): Promise<Buffer>;
  write(p: string, data: Buffer): Promise<void>;
  close(): Promise<void>;
}

/** Keeps every remote path inside the entry's root folder. */
export function confine(root: string | undefined, p: string) {
  const base = path.posix.resolve("/", root || "/");
  const full = path.posix.resolve(base, "." + path.posix.resolve("/", p || "/"));
  if (full !== base && !full.startsWith(base === "/" ? "/" : base + "/")) throw new Error("Path is outside the allowed folder");
  return full;
}

export async function openServer(e: AccessEntry): Promise<ServerOps> {
  const host = e.url.replace(/^(s?ftp|ftps):\/\//i, "").replace(/\/.*$/, "");
  if (e.type === "sftp") {
    const c = new SftpClient();
    await c.connect({ host, port: e.port || 22, username: e.username, ...(e.secret.includes("BEGIN") ? { privateKey: e.secret } : { password: e.secret }), readyTimeout: 20_000 });
    return {
      list: async (d) => (await c.list(confine(e.rootDir, d))).map((i) => `${i.type === "d" ? "[dir] " : ""}${i.name} (${i.size} bytes)`),
      read: async (p) => (await c.get(confine(e.rootDir, p))) as Buffer,
      write: async (p, data) => void (await c.put(data, confine(e.rootDir, p))),
      close: async () => void (await c.end().catch(() => {})),
    };
  }
  const c = new FtpClient(20_000);
  const opts = { host, port: e.port || 21, user: e.username, password: e.secret };
  try {
    await c.access({ ...opts, secure: true, secureOptions: { rejectUnauthorized: false } });
  } catch {
    c.close();
    await c.access({ ...opts, secure: false }); // some hosts only offer plain FTP
  }
  return {
    list: async (d) => (await c.list(confine(e.rootDir, d))).map((i) => `${i.isDirectory ? "[dir] " : ""}${i.name} (${i.size} bytes)`),
    read: async (p) => {
      const chunks: Buffer[] = [];
      await c.downloadTo(new Writable({ write(ch, _enc, cb) { chunks.push(Buffer.from(ch)); cb(); } }), confine(e.rootDir, p));
      return Buffer.concat(chunks);
    },
    write: async (p, data) => void (await c.uploadFrom(Readable.from(data), confine(e.rootDir, p))),
    close: async () => c.close(),
  };
}

/** Saves the current remote file locally before it is overwritten, so any change can be undone. */
export async function backupRemote(ops: ServerOps, remote: string, backupDir: string) {
  try {
    const old = await ops.read(remote);
    await fs.mkdir(backupDir, { recursive: true });
    const name = `${Date.now()}-${remote.replace(/[^\w.-]+/g, "_")}`;
    await fs.writeFile(path.join(backupDir, name), old);
    return name;
  } catch {
    return null; // new file: nothing to back up
  }
}

// ---------- Logged-in browsing (admin panels without an API) ----------

export type SiteStep = { action: "goto" | "click" | "fill" | "select" | "check" | "upload" | "press" | "read" | "fields"; selector?: string; value?: string };

// "guard" is for work nobody approves step by step: these never happen there
const RISKY_PATH = /(delete|destroy|remove|trash|refund|\busers?\b|roles?\b|permissions?|payments?|settings?|\borders?\b|backups?|log-?out)(?=[/?&#=_.-]|$)/i;
const RISKY_BUTTON = /\b(delete|remove|trash|destroy|refund|cancel order|log ?out|sign ?out|deactivate|ban|reset password|bulk)\b/i;
const PRICE_FIELD = /price|mrp|\bcost\b|amount|discount/i;

/** What is on the form, with a selector for each field, so an agent can fill an admin panel it has never seen. */
async function describeForm(page: Page) {
  return page.evaluate(() => {
    const q = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const selector = (el: Element) => {
      if (el.id) return /^[A-Za-z][\w-]*$/.test(el.id) ? "#" + el.id : `[id="${q(el.id)}"]`;
      const name = el.getAttribute("name");
      if (name) return `${el.tagName.toLowerCase()}[name="${q(name)}"]`;
      const parts: string[] = [];
      for (let cur: Element | null = el; cur && cur !== document.body && parts.length < 6; cur = cur.parentElement) {
        const same = cur.parentElement ? [...cur.parentElement.children].filter((c) => c.tagName === cur!.tagName) : [];
        parts.unshift(cur.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(cur) + 1})` : ""));
        if (cur.parentElement?.id) { parts.unshift(`[id="${q(cur.parentElement.id)}"]`); break; }
      }
      return parts.join(" > ");
    };
    const text = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const fields = [...document.querySelectorAll('input:not([type="hidden"]), textarea, select, [contenteditable="true"], iframe[id$="_ifr"], iframe.cke_wysiwyg_frame')].slice(0, 80).map((el) => {
      const i = el as HTMLInputElement;
      const label = text(i.labels?.[0]?.textContent) || text(el.getAttribute("aria-label")) || text(i.placeholder) || text(el.closest("div")?.querySelector("label")?.textContent);
      const options = el.tagName === "SELECT" ? " options: " + [...(el as unknown as HTMLSelectElement).options].slice(0, 30).map((o) => text(o.label)).join(" / ") : "";
      const hidden = !(el as HTMLElement).offsetParent ? " (hidden)" : "";
      return `field ${selector(el)} | ${el.tagName.toLowerCase()}${el.tagName === "INPUT" ? ":" + i.type : ""} | ${label || "(no label)"}${i.required ? " | required" : ""}${hidden}${options}`;
    });
    const buttons = [...document.querySelectorAll('button, input[type="submit"], [role="button"], a')].filter((el) => (el as HTMLElement).offsetParent).slice(0, 60).map((el) => {
      const a = el as HTMLAnchorElement;
      const name = text(a.innerText || (el as HTMLInputElement).value || el.getAttribute("aria-label"));
      return name ? `${el.tagName === "A" ? "link" : "button"} ${el.tagName === "A" && a.getAttribute("href") ? `"${name}" -> ${a.getAttribute("href")!.slice(0, 120)}` : `${selector(el)} "${name}"`}` : "";
    }).filter(Boolean);
    return [...fields, ...buttons].join("\n").slice(0, 6000);
  });
}

/** Fills inputs, dropdown-free rich editors (TinyMCE, CKEditor, Summernote, Quill) and plain editable boxes. */
async function fillField(page: Page, selector: string, value: string) {
  const el = page.locator(selector).first();
  await el.waitFor({ state: "attached", timeout: 6000 });
  const kind = await el.evaluate((n) => ({ tag: n.tagName, editable: (n as HTMLElement).isContentEditable, shown: !!(n as HTMLElement).offsetParent }));
  const html = /<[a-z][^>]*>/i.test(value);
  if (kind.tag === "IFRAME") {
    await el.contentFrame().locator("body").evaluate((body, [v, isHtml]) => { if (isHtml) body.innerHTML = v as string; else body.textContent = v as string; body.dispatchEvent(new Event("input", { bubbles: true })); }, [value, html] as const);
  } else if (kind.editable && html) {
    await el.evaluate((n, v) => { n.innerHTML = v; n.dispatchEvent(new Event("input", { bubbles: true })); }, value);
  } else if (kind.tag === "TEXTAREA") {
    // an editor library may hide the textarea and keep its own copy of the text
    await el.evaluate((n, v) => {
      const t = n as HTMLTextAreaElement;
      const w = window as any;
      const tiny = t.id && w.tinymce?.get?.(t.id);
      const cke = w.CKEDITOR?.instances?.[t.id] ?? w.CKEDITOR?.instances?.[t.name];
      if (tiny) { tiny.setContent(v); tiny.save(); return; }
      if (cke) { cke.setData(v); t.value = v; return; }
      if (w.jQuery?.fn?.summernote && w.jQuery(t).data("summernote")) w.jQuery(t).summernote("code", v);
      t.value = v;
      t.dispatchEvent(new Event("input", { bubbles: true }));
      t.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  } else await el.fill(value, { timeout: 6000 });
}

const labelOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((n) => {
    const i = n as HTMLInputElement;
    return [n.getAttribute("name"), n.id, i.placeholder, n.getAttribute("aria-label"), i.labels?.[0]?.textContent].filter(Boolean).join(" ");
  }, undefined, { timeout: 6000 });

const buttonText = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((n) => {
    const e = n as HTMLInputElement;
    return [(n as HTMLElement).innerText, e.value, n.getAttribute("aria-label"), n.getAttribute("title"), n.getAttribute("name"), n.getAttribute("href"), n.closest("form")?.getAttribute("action")].filter(Boolean).join(" ");
  }, undefined, { timeout: 6000 });

/**
 * Logs into the site with the stored credentials (the model never sees them), runs steps on the same site,
 * and returns what is visible plus a screenshot. CAPTCHA/2FA are NOT bypassed: the login just reports failure.
 */
export async function siteSession(e: AccessEntry, steps: SiteStep[], shotsDir: string, opts: { guard?: boolean; stopOnFail?: boolean; filesRoot?: string } = {}) {
  const origin = new URL(/^https?:\/\//i.test(e.url) ? e.url : `https://${e.url}`).origin;
  const loginUrl = e.loginUrl ? new URL(e.loginUrl, origin).toString() : origin + (e.type === "wordpress" ? "/wp-login.php" : "/");
  // hosted shops often keep the admin panel on another domain: the login page the Chairman entered is allowed too
  const adminOrigin = new URL(loginUrl).origin;
  const allowed = new Set([origin, adminOrigin]);
  const browser = await launch();
  const notes: string[] = [];
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    if (opts.guard) {
      page.on("dialog", (d) => void d.dismiss().catch(() => {}));
      await page.route("**/*", (route) => {
        const r = route.request();
        const deletes = r.method() === "DELETE" || /(^|&)_method=delete/i.test(r.postData() ?? "") || /name="_method"\s+delete/i.test(r.postData() ?? "");
        if (deletes) notes.push("BLOCKED a delete request");
        return deletes ? route.abort() : route.continue();
      });
    }
    await page.goto(loginUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });
    const pw = page.locator('input[type="password"]:visible').first();
    // app-style login pages draw the form a few seconds after the page loads
    await pw.waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
    if (await pw.count()) {
      // never type the password into a page we were redirected to elsewhere
      if (!allowed.has(new URL(page.url()).origin)) throw new Error(`The login page redirected to ${new URL(page.url()).origin}. Put that address in "Login page" if it is yours.`);
      const user = page.locator('input[type="email"]:visible, input[name*="user" i]:visible, input[name="log"]:visible, input[type="text"]:visible').first();
      if (await user.count()) await user.fill(e.username);
      await pw.fill(e.secret);
      await Promise.all([page.waitForLoadState("domcontentloaded", { timeout: 25_000 }).catch(() => {}), pw.press("Enter")]);
      await pw.waitFor({ state: "hidden", timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      if (await page.locator('input[type="password"]:visible').count()) {
        notes.push("LOGIN FAILED or needs extra verification (wrong credentials, 2FA or CAPTCHA). Stopped.");
        steps = [];
      } else notes.push("Logged in.");
    } else notes.push("No login form found on the login page; continuing without logging in.");

    let read = "";
    let stepFailed = false;
    for (const s of steps.slice(0, 40)) {
      // what was filled can be long: name the step by its field
      const name = `${s.action} ${s.selector ?? (s.value ?? "").slice(0, 120)}`;
      try {
        if (s.action === "goto" && s.value) {
          const u = new URL(s.value, adminOrigin);
          if (!allowed.has(u.origin)) throw new Error("only pages on the site or its admin panel are allowed");
          if (opts.guard && RISKY_PATH.test(u.pathname + u.search)) throw new Error("this page is off limits for unattended work (users, orders, payments, settings, delete)");
          await page.goto(u.toString(), { waitUntil: "domcontentloaded", timeout: 25_000 });
          await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
        } else if (s.action === "click" && s.selector) {
          if (opts.guard && RISKY_BUTTON.test(await buttonText(page, s.selector))) throw new Error("this button is off limits for unattended work");
          await page.click(s.selector, { timeout: 6000 });
          await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
        } else if (s.action === "fill" && s.selector) {
          if (opts.guard && (s.value ?? "").trim() && PRICE_FIELD.test(await labelOf(page, s.selector))) throw new Error("a price field: the team never fills prices. If the form requires one, tell the Chairman with human_task");
          await fillField(page, s.selector, s.value ?? "");
        } else if (s.action === "select" && s.selector) {
          const el = page.locator(s.selector).first();
          await el.selectOption({ label: s.value ?? "" }, { timeout: 6000 }).catch(() => el.selectOption(s.value ?? "", { timeout: 6000 }));
        } else if (s.action === "check" && s.selector) await page.locator(s.selector).first().setChecked(s.value !== "false", { timeout: 6000 });
        else if (s.action === "upload" && s.selector) {
          if (!opts.filesRoot) throw new Error("uploading is not available here");
          const assets = path.resolve(opts.filesRoot, "assets");
          const file = path.resolve(opts.filesRoot, s.value ?? "");
          if (!file.startsWith(assets + path.sep) || !/\.(png|jpe?g|webp|gif)$/i.test(file)) throw new Error("only pictures the Chairman put in assets/ can be uploaded");
          await page.locator(s.selector).first().setInputFiles(file, { timeout: 6000 });
        } else if (s.action === "press") {
          if (opts.guard && !/^(Enter|Tab|Escape)$/.test(s.value ?? "Enter")) throw new Error("only Enter, Tab and Escape");
          await page.keyboard.press(s.value ?? "Enter");
        } else if (s.action === "read") read += (await page.locator(s.selector || "body").first().innerText({ timeout: 6000 })).slice(0, 4000) + "\n";
        else if (s.action === "fields") read += (await describeForm(page)) + "\n";
        else throw new Error("this step is missing its selector or value");
        const now = new URL(page.url());
        if (!allowed.has(now.origin)) throw new Error("navigated off the site");
        if (opts.guard && RISKY_PATH.test(now.pathname)) throw new Error(`landed on an off-limits page (${now.pathname})`);
        notes.push(`OK: ${name}`);
      } catch (err) {
        stepFailed = true;
        notes.push(`FAILED: ${name} - ${(err as Error).message.split("\n")[0]}`);
        if (opts.stopOnFail) break;
      }
    }
    await page.waitForTimeout(500);
    await fs.mkdir(shotsDir, { recursive: true });
    const shot = `${Date.now()}.png`;
    await page.screenshot({ path: path.join(shotsDir, shot), fullPage: false });
    const visible = (await page.evaluate(() => document.body?.innerText ?? "")).slice(0, 2500);
    const report = redact(`Now at: ${page.url()}\nTitle: ${await page.title()}\n${notes.join("\n")}\n${read ? `\nRead:\n${read.slice(0, 9000)}` : ""}\nVisible text:\n${visible}`, [e]);
    return { report, shot, page: page.url(), stepFailed, failed: notes.some((n) => n.startsWith("LOGIN FAILED")) };
  } finally {
    await browser.close().catch(() => {});
  }
}

/** A page of the owner's own shop, as a visitor sees it (not logged in). */
export async function publicPage(e: AccessEntry, url: string) {
  const site = new URL(/^https?:\/\//i.test(e.url) ? e.url : `https://${e.url}`);
  const bare = (h: string) => h.replace(/^www\./, "");
  const own = (u: URL) => u.protocol.startsWith("http") && bare(u.host) === bare(site.host);
  const target = new URL(url, site);
  if (!own(target)) throw new Error(`Give the page's public address on ${site.host}`);
  const browser = await launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    const res = await page.goto(target.toString(), { waitUntil: "domcontentloaded", timeout: 25_000 });
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    if (!own(new URL(page.url()))) throw new Error("That address leads away from the shop");
    const links = await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => (a as HTMLAnchorElement).href));
    const text = await page.evaluate(() => document.body?.innerText ?? "");
    return { status: res?.status() ?? 0, links, text };
  } finally {
    await browser.close().catch(() => {});
  }
}

/** One-line connection test used by the "Test" button. */
export async function testAccess(e: AccessEntry, shotsDir: string): Promise<string> {
  if (e.type === "wordpress") {
    const r = await wpRequest(e, "GET", "/wp-json/wp/v2/users/me?context=edit");
    if (r.status === 200) {
      const j = JSON.parse(r.text.replace(/\n…\(truncated\)$/, "") || "{}");
      return `Connected as ${j.name ?? e.username} (roles: ${(j.roles ?? []).join(", ") || "unknown"})`;
    }
    throw new Error(`WordPress answered HTTP ${r.status}. Check the username and the application password.`);
  }
  if (e.type === "ftp" || e.type === "sftp") {
    const ops = await openServer(e);
    try {
      const items = await ops.list("/");
      return `Connected. ${items.length} item(s) in the allowed folder.`;
    } finally {
      await ops.close();
    }
  }
  if (e.type === "gsc") {
    await googleToken(e);
    const res = await fetch(`${GSC_BASE()}/sites`, { headers: { authorization: `Bearer ${await googleToken(e)}` }, signal: AbortSignal.timeout(20_000) });
    const j = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(`Search Console: ${j.error?.message ?? res.status}`);
    const sites = (j.siteEntry ?? []).map((s: any) => s.siteUrl);
    return sites.length ? `Connected. Properties this account can read: ${sites.join(", ")}` : "Authenticated, but no property is shared with this service account yet (add its email as a user in Search Console).";
  }
  if (e.type === "login") {
    const r = await siteSession(e, [], shotsDir);
    if (r.failed) throw new Error("Login did not succeed (wrong credentials, 2FA or CAPTCHA).");
    return `Logged in. Landed on ${r.page}`;
  }
  return "Stored. (This type has no automatic test.)";
}
