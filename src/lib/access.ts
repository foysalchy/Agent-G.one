/* eslint-disable @typescript-eslint/no-explicit-any */
import path from "node:path";
import fs from "node:fs/promises";
import { Readable, Writable } from "node:stream";
import { SignJWT, importPKCS8 } from "jose";
import { Client as FtpClient } from "basic-ftp";
import SftpClient from "ssh2-sftp-client";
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

type Step = { action: "goto" | "click" | "fill" | "press" | "read"; selector?: string; value?: string };

/**
 * Logs into the site with the stored credentials (the model never sees them), runs steps on the same site,
 * and returns what is visible plus a screenshot. CAPTCHA/2FA are NOT bypassed: the login just reports failure.
 */
export async function siteSession(e: AccessEntry, steps: Step[], shotsDir: string) {
  const origin = new URL(/^https?:\/\//i.test(e.url) ? e.url : `https://${e.url}`).origin;
  const loginUrl = e.loginUrl ? new URL(e.loginUrl, origin).toString() : origin + (e.type === "wordpress" ? "/wp-login.php" : "/");
  // hosted shops often keep the admin panel on another domain: the login page the Chairman entered is allowed too
  const adminOrigin = new URL(loginUrl).origin;
  const allowed = new Set([origin, adminOrigin]);
  const browser = await launch();
  const notes: string[] = [];
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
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
    for (const s of steps.slice(0, 15)) {
      try {
        if (s.action === "goto" && s.value) {
          const u = new URL(s.value, adminOrigin);
          if (!allowed.has(u.origin)) throw new Error("only pages on the site or its admin panel are allowed");
          await page.goto(u.toString(), { waitUntil: "domcontentloaded", timeout: 25_000 });
        } else if (s.action === "click" && s.selector) await page.click(s.selector, { timeout: 6000 });
        else if (s.action === "fill" && s.selector) await page.fill(s.selector, s.value ?? "", { timeout: 6000 });
        else if (s.action === "press") await page.keyboard.press(s.value ?? "Enter");
        else if (s.action === "read") read += (await page.locator(s.selector || "body").first().innerText({ timeout: 6000 })).slice(0, 4000) + "\n";
        if (!allowed.has(new URL(page.url()).origin)) throw new Error("navigated off the site");
        notes.push(`OK: ${s.action} ${s.selector ?? s.value ?? ""}`);
      } catch (err) {
        notes.push(`FAILED: ${s.action} ${s.selector ?? s.value ?? ""} - ${(err as Error).message.split("\n")[0]}`);
      }
    }
    await page.waitForTimeout(500);
    await fs.mkdir(shotsDir, { recursive: true });
    const shot = `${Date.now()}.png`;
    await page.screenshot({ path: path.join(shotsDir, shot), fullPage: false });
    const visible = (await page.evaluate(() => document.body?.innerText ?? "")).slice(0, 2500);
    const report = redact(`Now at: ${page.url()}\nTitle: ${await page.title()}\n${notes.join("\n")}\n${read ? `\nRead:\n${read}` : ""}\nVisible text:\n${visible}`, [e]);
    return { report, shot, page: page.url(), failed: notes.some((n) => n.startsWith("LOGIN FAILED")) };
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
