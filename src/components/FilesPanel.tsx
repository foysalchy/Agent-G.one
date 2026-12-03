"use client";

import { useRef, useState } from "react";
import { withBase } from "@/lib/basePath";

const IMG = /\.(png|jpe?g|gif|webp|svg|ico)$/i;
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|docx|xlsx|woff2?|ttf|otf)$/i;

export default function FilesPanel({ projectId, files, canEdit, onChanged, onOpen }: { projectId: string; files: string[]; canEdit: boolean; onChanged: () => void; onOpen: (path: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const src = (p: string) => withBase(`/api/projects/${projectId}/asset?path=${encodeURIComponent(p)}`);

  async function upload(list: FileList | File[]) {
    const arr = Array.from(list);
    if (!arr.length) return;
    setBusy(true);
    setError("");
    setMsg("");
    const fd = new FormData();
    arr.forEach((f) => fd.append("file", f));
    try {
      const res = await fetch(withBase(`/api/projects/${projectId}/upload`), { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Upload failed");
      setMsg(`Uploaded ${j.saved.length} file${j.saved.length > 1 ? "s" : ""} to assets/${j.failed?.length ? `. Skipped: ${j.failed.join("; ")}` : ""}`);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    }
    setBusy(false);
  }

  async function remove(p: string) {
    if (!confirm(`Delete ${p}?`)) return;
    const res = await fetch(src(p), { method: "DELETE" });
    if (res.ok) onChanged();
    else setError((await res.json().catch(() => ({}))).error ?? "Delete failed");
  }

  const uploads = files.filter((f) => f.startsWith("assets/"));
  const output = files.filter((f) => !f.startsWith("assets/"));

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-medium">Your uploads <span className="text-xs font-normal text-zinc-500">brand logo, brief, product photos…</span></h2>
        </div>
        {canEdit && (
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files); }}
            onClick={() => input.current?.click()}
            className={`mb-3 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-8 text-center text-sm ${over ? "border-[var(--accent)] bg-orange-50 dark:bg-orange-950/20" : "border-zinc-300 dark:border-zinc-700"}`}
          >
            <div className="text-2xl" aria-hidden>⬆</div>
            <div className="font-medium">{busy ? "Uploading…" : "Drop files here or click to choose"}</div>
            <div className="text-xs text-zinc-500">Images, PDF, text, CSV, JSON, fonts… up to 10 MB each. The whole team can see them; agents can look at images.</div>
            <input ref={input} type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
          </div>
        )}
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        {msg && <p className="mb-2 text-sm text-emerald-700">{msg}</p>}
        {uploads.length === 0 ? (
          <p className="text-sm text-zinc-500">Nothing uploaded yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {uploads.map((p) => (
              <li key={p} className="group relative overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
                {IMG.test(p) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={src(p)} alt={p} className="h-28 w-full bg-zinc-100 object-contain dark:bg-zinc-900" />
                ) : (
                  <div className="flex h-28 items-center justify-center bg-zinc-100 text-3xl text-zinc-400 dark:bg-zinc-900" aria-hidden>▤</div>
                )}
                <div className="flex items-center justify-between gap-1 px-2 py-1 text-xs">
                  <button onClick={() => (BINARY.test(p) ? window.open(src(p), "_blank") : onOpen(p))} className="truncate text-left underline" title={p}>{p.replace("assets/", "")}</button>
                  {canEdit && <button onClick={() => remove(p)} className="text-red-600" aria-label={`Delete ${p}`}>✕</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">Team output <span className="text-xs font-normal text-zinc-500">({output.length} files, shared by all runs)</span></h2>
          <a href={withBase(`/api/projects/${projectId}/download`)} className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white dark:bg-white dark:text-zinc-900">Download .zip</a>
        </div>
        {output.length === 0 ? (
          <p className="text-sm text-zinc-500">No files yet. Start a build and the team will save its work here.</p>
        ) : (
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {output.map((p) => (
              <li key={p}><button onClick={() => (BINARY.test(p) ? window.open(src(p), "_blank") : onOpen(p))} className="break-all text-left underline">{p}</button></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
