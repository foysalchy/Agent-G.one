import fs from "node:fs/promises";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";

const ROOT = path.join(process.cwd(), "workspace");
export const MAX_UPLOAD = 10 * 1024 * 1024;
export const MAX_VIDEO = 100 * 1024 * 1024;

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4",
  pdf: "application/pdf", txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json", html: "text/html", css: "text/css",
  js: "text/javascript", xml: "application/xml", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
};
const VISION = new Set(["png", "jpg", "jpeg", "gif", "webp"]);

export const extOf = (p: string) => path.extname(p).slice(1).toLowerCase();
export const mimeOf = (p: string) => MIME[extOf(p)] ?? "application/octet-stream";
export const isImage = (p: string) => VISION.has(extOf(p));
export const isVideo = (p: string) => ["mp4", "webm", "mov", "m4v"].includes(extOf(p));
export const isUploadable = (name: string) => extOf(name) in MIME;

function resolve(projectId: string, rel: string) {
  const base = path.join(ROOT, projectId);
  const full = path.resolve(base, rel);
  if (!full.startsWith(base + path.sep)) throw new Error("Path escapes the project folder");
  return { base, full };
}

/** Saves an upload under <folder>/ (default assets/). Never overwrites: a number is added to duplicates. */
export async function saveAsset(projectId: string, filename: string, data: Buffer, folder = "assets") {
  const limit = isVideo(filename) ? MAX_VIDEO : MAX_UPLOAD;
  if (data.length > limit) throw new Error(`File is larger than ${limit / 1024 / 1024} MB`);
  if (!isUploadable(filename)) throw new Error(`File type .${extOf(filename) || "?"} is not allowed`);
  const clean = path.basename(filename).replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "-").slice(-80) || "file";
  const dir = folder.replace(/[^\w/-]+/g, "").replace(/^\/+|\.\./g, "") || "assets";
  const ext = path.extname(clean);
  const stem = clean.slice(0, clean.length - ext.length);
  let rel = `${dir}/${clean}`;
  for (let n = 2; ; n++) {
    const { full } = resolve(projectId, rel);
    try {
      await fs.access(full);
      rel = `${dir}/${stem}-${n}${ext}`;
    } catch {
      break;
    }
  }
  const { full } = resolve(projectId, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, data);
  return { path: rel, size: data.length, type: mimeOf(rel) };
}

/** Reads a stored file. Dot-folders are private, except screenshots in .qa/. */
export async function readAssetRaw(projectId: string, rel: string) {
  const clean = rel.replace(/\\/g, "/");
  const hidden = clean.split("/").some((s) => s.startsWith("."));
  if (hidden && !(clean.startsWith(".qa/") && extOf(clean) === "png" && !clean.includes(".."))) throw new Error("Not found");
  return fs.readFile(resolve(projectId, clean).full);
}

export async function deleteAsset(projectId: string, rel: string) {
  const clean = rel.replace(/\\/g, "/");
  if (!/^(assets|references|products|outputs)\//.test(clean)) throw new Error("Only uploaded or generated creative files can be deleted here");
  await fs.rm(resolve(projectId, clean).full, { force: true });
}

/** Image content blocks for vision, from project-folder paths (max 4 images, 4 MB each). */
export async function imageBlocks(projectId: string, paths: string[]): Promise<Anthropic.ImageBlockParam[]> {
  const out: Anthropic.ImageBlockParam[] = [];
  for (const p of paths.filter(isImage).slice(-4)) {
    try {
      const buf = await readAssetRaw(projectId, p);
      if (buf.length > 4 * 1024 * 1024) continue;
      const ext = extOf(p);
      out.push({ type: "image", source: { type: "base64", media_type: (ext === "jpg" ? "image/jpeg" : mimeOf(p)) as "image/png", data: buf.toString("base64") } });
    } catch {
      /* skip unreadable */
    }
  }
  return out;
}

export const parseAttachments = (json: string): string[] => {
  try {
    const a = JSON.parse(json || "[]");
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};
