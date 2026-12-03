import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type Anthropic from "@anthropic-ai/sdk";
import type { Page } from "playwright-core";
import { launch, serve } from "./qa";
import { isVideo, mimeOf } from "./assets";

const ROOT = path.join(process.cwd(), "workspace");

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "design";
const dim = (n: unknown, d: number) => Math.min(4000, Math.max(200, Math.round(Number(n) || d)));

async function uniqueName(base: string, stem: string, ext: string) {
  for (let n = 1; ; n++) {
    const name = n === 1 ? stem : `${stem}-${n}`;
    if (!(await fs.stat(path.join(base, "outputs", `${name}.${ext}`)).then(() => true, () => false))) return name;
  }
}

/** Opens a project HTML file on a loopback-only server. Only that server (plus data:/blob:) is reachable from the page. */
async function withPage<T>(projectId: string, rel: string, size: { width: number; height: number }, scale: number, fn: (page: Page, problems: string[]) => Promise<T>, record?: string) {
  const base = path.join(ROOT, projectId);
  const server = await serve(base);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await launch();
  const problems: string[] = [];
  try {
    const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: scale, ...(record ? { recordVideo: { dir: record, size } } : {}) });
    const page = await ctx.newPage();
    await page.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(origin) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
      problems.push(`Blocked external resource (use files from the project folder): ${u.slice(0, 100)}`);
      return route.abort();
    });
    page.on("pageerror", (e) => problems.push(`JS error: ${e.message.slice(0, 200)}`));
    page.on("response", (r) => r.status() >= 400 && r.url().startsWith(origin) && problems.push(`Missing file (HTTP ${r.status()}): ${r.url().replace(origin, "")}`));
    await page.goto(`${origin}/${rel.replace(/^\/+/, "")}`, { waitUntil: "load", timeout: 20_000 });
    const out = await fn(page, problems);
    await ctx.close(); // finalises a recording
    return { out, problems: [...new Set(problems)] };
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
}

/** Saves a generated image (PNG) to outputs/ under a unique name. */
export async function saveOutputImage(projectId: string, name: string, buf: Buffer) {
  const base = path.join(ROOT, projectId);
  const stem = await uniqueName(base, slug(name), "png");
  await fs.mkdir(path.join(base, "outputs"), { recursive: true });
  await fs.writeFile(path.join(base, "outputs", `${stem}.png`), buf);
  return `outputs/${stem}.png`;
}

/** Renders HTML/CSS (and the project's images, logos, fonts) to a PNG. This is how designs are made. */
export async function renderDesign(projectId: string, name: string, html: string, width: unknown, height: unknown, scale: unknown) {
  const base = path.join(ROOT, projectId);
  const stem = await uniqueName(base, slug(name), "png");
  const w = dim(width, 1080);
  const h = dim(height, 1080);
  await fs.mkdir(path.join(base, "outputs"), { recursive: true });
  const src = `outputs/${stem}.html`;
  await fs.writeFile(path.join(base, src), html, "utf8");
  const sf = Math.min(2, Math.max(1, Number(scale) || 1));
  const { problems } = await withPage(projectId, src, { width: w, height: h }, sf, async (page) => {
    await page.evaluate(() => (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready).catch(() => {});
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(base, "outputs", `${stem}.png`), clip: { x: 0, y: 0, width: w, height: h } });
  });
  return { file: `outputs/${stem}.png`, source: src, width: w, height: h, problems };
}

/** Records an HTML/CSS/JS animation in a real browser (real time) into a WebM video. */
export async function renderVideo(projectId: string, name: string, html: string, seconds: unknown, width: unknown, height: unknown) {
  const base = path.join(ROOT, projectId);
  const stem = await uniqueName(base, slug(name), "webm");
  const w = dim(width, 1280);
  const h = dim(height, 720);
  const secs = Math.min(30, Math.max(2, Number(seconds) || 8));
  await fs.mkdir(path.join(base, "outputs"), { recursive: true });
  const src = `outputs/${stem}.html`;
  await fs.writeFile(path.join(base, src), html, "utf8");
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "aigentg-vid-"));
  try {
    const { out, problems } = await withPage(
      projectId,
      src,
      { width: w, height: h },
      1,
      async (page) => {
        await page.waitForTimeout(secs * 1000);
        return page.video();
      },
      tmp,
    );
    const vid = out as { path(): Promise<string> } | null;
    const tmpFile = vid ? await vid.path() : null;
    if (!tmpFile) throw new Error("The browser did not produce a video");
    await fs.copyFile(tmpFile, path.join(base, "outputs", `${stem}.webm`));
    return { file: `outputs/${stem}.webm`, source: src, seconds: secs, width: w, height: h, problems };
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

/** Samples frames from an uploaded/generated video so an agent can actually look at it. */
export async function videoFrames(projectId: string, rel: string, count: number): Promise<{ blocks: Anthropic.ImageBlockParam[]; duration: number }> {
  if (!isVideo(rel) || rel.split("/").some((s) => s.startsWith(".") || s === "..")) throw new Error("Give a path to a video file in the project (mp4, webm, mov)");
  const base = path.join(ROOT, projectId);
  const full = path.resolve(base, rel);
  if (!full.startsWith(base + path.sep)) throw new Error("Path escapes the project folder");
  await fs.access(full);
  const n = Math.min(6, Math.max(1, Math.round(count) || 4));
  const server = await serve(base);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage();
    await page.goto(`${origin}/__blank__`, { waitUntil: "domcontentloaded" }).catch(() => {});
    const res = await page.evaluate(
      async ({ src, n, mime }) => {
        const v = document.createElement("video");
        v.muted = true;
        v.preload = "auto";
        v.crossOrigin = "anonymous";
        v.src = src;
        await new Promise<void>((ok, bad) => {
          v.onloadeddata = () => ok();
          v.onerror = () => bad(new Error("The browser cannot decode this video (" + mime + ")"));
          setTimeout(() => bad(new Error("Video load timed out")), 20000);
        });
        const dur = isFinite(v.duration) ? v.duration : 0;
        const frames: string[] = [];
        const scale = Math.min(1, 800 / (v.videoWidth || 800));
        const c = document.createElement("canvas");
        c.width = Math.round((v.videoWidth || 800) * scale);
        c.height = Math.round((v.videoHeight || 450) * scale);
        const ctx = c.getContext("2d")!;
        for (let i = 0; i < n; i++) {
          const t = dur ? (dur * (i + 0.5)) / n : 0;
          await new Promise<void>((ok) => {
            v.onseeked = () => ok();
            v.currentTime = t;
            setTimeout(ok, 4000);
          });
          ctx.drawImage(v, 0, 0, c.width, c.height);
          frames.push(c.toDataURL("image/jpeg", 0.8).split(",")[1]);
        }
        return { dur, frames };
      },
      { src: `${origin}/${rel.split("/").map(encodeURIComponent).join("/")}`, n, mime: mimeOf(rel) },
    );
    return {
      duration: res.dur,
      blocks: res.frames.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } })),
    };
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
}
