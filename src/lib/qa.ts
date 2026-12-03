import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, type Browser } from "playwright-core";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
};

type Step = { action: "click" | "fill" | "press"; selector?: string; value?: string };
export type CheckResult = { report: string; shot: string; errors: string[]; page: string };

/** Static server for one project folder, bound to loopback only. */
export function serve(base: string): Promise<http.Server> {
  const server = http.createServer(async (req, res) => {
    try {
      let rel = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      if (rel.endsWith("/")) rel += "index.html";
      const full = path.resolve(base, "." + rel);
      if (full !== base && !full.startsWith(base + path.sep)) throw new Error("escape");
      const data = await fs.readFile(full);
      res.setHeader("content-type", MIME[path.extname(full).toLowerCase()] ?? "application/octet-stream");
      res.setHeader("accept-ranges", "bytes");
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
      if (m && data.length) {
        const start = m[1] ? Number(m[1]) : Math.max(0, data.length - Number(m[2] || 0));
        const end = m[1] && m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1;
        res.statusCode = 206;
        res.setHeader("content-range", `bytes ${start}-${end}/${data.length}`);
        res.end(data.subarray(start, end + 1));
        return;
      }
      res.end(data);
    } catch {
      res.statusCode = 404;
      res.end("not found");
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

export async function launch(): Promise<Browser> {
  // Use the Edge/Chrome already installed on the machine; no browser download needed.
  let last: unknown;
  for (const channel of ["msedge", "chrome"]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch (e) {
      last = e;
    }
  }
  try {
    return await chromium.launch({ headless: true });
  } catch {
    throw new Error(`No browser available for QA (install Microsoft Edge or Chrome). ${last instanceof Error ? last.message.split("\n")[0] : ""}`);
  }
}

/** Opens a project page in a real browser, runs optional steps, and reports errors + a screenshot. */
export async function browserCheck(base: string, shotsDir: string, page: string, steps: Step[]): Promise<CheckResult> {
  const server = await serve(base);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let browser: Browser | undefined;
  const errors: string[] = [];
  const notes: string[] = [];
  try {
    browser = await launch();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage();
    // Sandbox: only the project's own server is reachable.
    await p.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(origin) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
      notes.push(`Blocked external request: ${u.slice(0, 120)}`);
      return route.abort();
    });
    p.on("console", (m) => m.type() === "error" && errors.push(`console.error: ${m.text().slice(0, 300)}`));
    p.on("pageerror", (e) => errors.push(`JS exception: ${e.message.slice(0, 300)}`));
    p.on("response", (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()} for ${r.url().replace(origin, "")}`));

    const target = origin + "/" + page.replace(/^\/+/, "");
    await p.goto(target, { waitUntil: "load", timeout: 15_000 });
    for (const s of steps.slice(0, 12)) {
      try {
        if (s.action === "click" && s.selector) await p.click(s.selector, { timeout: 4000 });
        else if (s.action === "fill" && s.selector) await p.fill(s.selector, s.value ?? "", { timeout: 4000 });
        else if (s.action === "press") await p.keyboard.press(s.value ?? "Enter");
        notes.push(`Step OK: ${s.action} ${s.selector ?? s.value ?? ""}`);
      } catch (e) {
        errors.push(`Step FAILED: ${s.action} ${s.selector ?? ""} — ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`);
      }
    }
    const title = await p.title();
    const text = (await p.evaluate(() => document.body?.innerText ?? "")).slice(0, 1500);
    await fs.mkdir(shotsDir, { recursive: true });
    const shot = `${Date.now()}.png`;
    await p.screenshot({ path: path.join(shotsDir, shot), fullPage: true });
    const uniq = [...new Set(errors)];
    const report =
      `Page: ${page}  Title: "${title}"\n` +
      (uniq.length ? `ERRORS FOUND (${uniq.length}):\n- ${uniq.join("\n- ")}\n` : "No console errors, JS exceptions or failed requests.\n") +
      (notes.length ? `Notes:\n- ${notes.slice(0, 15).join("\n- ")}\n` : "") +
      `Visible text (first 1500 chars):\n${text}`;
    return { report, shot, errors: uniq, page };
  } finally {
    await browser?.close().catch(() => {});
    server.close();
  }
}

/** Screenshot of a PUBLIC web page (every request is checked against private/internal addresses). Used when an agent shares its screen. */
export async function screenshotUrl(url: string, shotsDir: string) {
  const { assertPublic } = await import("./web");
  const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  await assertPublic(u);
  const browser = await launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    await page.route("**/*", async (route) => {
      try {
        const r = new URL(route.request().url());
        if (r.protocol === "data:" || r.protocol === "blob:") return route.continue();
        await assertPublic(r);
        return route.continue();
      } catch {
        return route.abort();
      }
    });
    await page.goto(u.toString(), { waitUntil: "load", timeout: 20_000 }).catch(() => {});
    await fs.mkdir(shotsDir, { recursive: true });
    const name = `${Date.now()}.png`;
    await page.screenshot({ path: path.join(shotsDir, name) });
    return { name, title: await page.title(), url: page.url() };
  } finally {
    await browser.close().catch(() => {});
  }
}
