import fs from "node:fs/promises";
import path from "node:path";

const ROOT = path.join(process.cwd(), "workspace");
const MAX_EDIT = 1024 * 1024; // 1 MB per file in the editor
const MAX_ENTRIES = 3000;

export class FsError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

/** Resolves a project-relative path. Dot-folders (.qa, .backups) are private; nothing may escape the project folder. */
function safe(projectId: string, rel: string) {
  const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!clean || clean.includes("\0")) throw new FsError(400, "A path is required");
  if (clean.split("/").some((s) => s === ".." || s.startsWith("."))) throw new FsError(400, "That path is not allowed");
  const base = path.join(ROOT, projectId);
  const full = path.resolve(base, clean);
  if (!full.startsWith(base + path.sep)) throw new FsError(400, "Path escapes the project folder");
  return { base, full, clean };
}

export type Entry = { path: string; type: "file" | "dir"; size: number; mtime: number };

export async function tree(projectId: string): Promise<Entry[]> {
  const base = path.join(ROOT, projectId);
  const out: Entry[] = [];
  async function walk(rel: string, depth: number) {
    if (depth > 10 || out.length >= MAX_ENTRIES) return;
    let items;
    try {
      items = await fs.readdir(path.join(base, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of items) {
      if (e.name.startsWith(".") || e.name === "node_modules") continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const st = await fs.stat(path.join(base, r)).catch(() => null);
      if (!st) continue;
      if (e.isDirectory()) {
        out.push({ path: r, type: "dir", size: 0, mtime: st.mtimeMs });
        await walk(r, depth + 1);
      } else out.push({ path: r, type: "file", size: st.size, mtime: st.mtimeMs });
    }
  }
  await walk("", 0);
  return out;
}

export async function readText(projectId: string, rel: string) {
  const { full, clean } = safe(projectId, rel);
  const st = await fs.stat(full).catch(() => null);
  if (!st || !st.isFile()) throw new FsError(404, "File not found");
  if (st.size > MAX_EDIT) throw new FsError(413, `File is larger than ${MAX_EDIT / 1024 / 1024} MB; download it instead`);
  const buf = await fs.readFile(full);
  if (buf.includes(0)) return { path: clean, binary: true as const, size: st.size, mtime: st.mtimeMs, content: "" };
  return { path: clean, binary: false as const, size: st.size, mtime: st.mtimeMs, content: buf.toString("utf8") };
}

/** Saves a text file. If it changed on disk since the editor loaded it (e.g. an agent wrote to it), refuses unless force. */
export async function writeText(projectId: string, rel: string, content: string, baseMtime?: number, force = false) {
  const { full, clean } = safe(projectId, rel);
  if (Buffer.byteLength(content) > 2 * MAX_EDIT) throw new FsError(413, "File is too large to save from the editor");
  const st = await fs.stat(full).catch(() => null);
  if (st?.isDirectory()) throw new FsError(400, "That is a folder");
  if (st && baseMtime !== undefined && !force && st.mtimeMs > baseMtime + 2) {
    throw new FsError(409, "This file was changed by someone else (maybe a team member) since you opened it.", { mtime: st.mtimeMs });
  }
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf8");
  return { path: clean, mtime: (await fs.stat(full)).mtimeMs };
}

export async function makeDir(projectId: string, rel: string) {
  await fs.mkdir(safe(projectId, rel).full, { recursive: true });
}

export async function moveEntry(projectId: string, from: string, to: string) {
  const a = safe(projectId, from);
  const b = safe(projectId, to);
  if (await fs.stat(b.full).then(() => true, () => false)) throw new FsError(409, "Something with that name already exists");
  if (b.full.startsWith(a.full + path.sep)) throw new FsError(400, "Cannot move a folder into itself");
  await fs.mkdir(path.dirname(b.full), { recursive: true });
  await fs.rename(a.full, b.full);
  return b.clean;
}

export async function removeEntry(projectId: string, rel: string) {
  const { full } = safe(projectId, rel);
  if (!(await fs.stat(full).then(() => true, () => false))) throw new FsError(404, "Not found");
  await fs.rm(full, { recursive: true, force: true });
}

/** Reads any file inside a project for the preview server (binary-safe). */
export async function readRaw(projectId: string, rel: string) {
  const { full } = safe(projectId, rel);
  const st = await fs.stat(full).catch(() => null);
  if (!st?.isFile()) throw new FsError(404, "Not found");
  return fs.readFile(full);
}

/** Deletes the entire project workspace directory and all its files/assets on disk. */
export async function deleteProjectDir(projectId: string) {
  if (!projectId || projectId.includes("/") || projectId.includes("\\") || projectId.includes("..")) return;
  await fs.rm(path.join(ROOT, projectId), { recursive: true, force: true });
}
