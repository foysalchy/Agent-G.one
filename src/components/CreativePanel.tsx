"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { withBase } from "@/lib/basePath";

type Item = { path: string; kind: "image" | "video" | "file"; size: number; mtime: number };
type Data = { references: Item[]; products: Item[]; outputs: Item[]; guide: { exists: boolean; mtime?: number; text?: string } };

const input = "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900";

const SIZES: [string, string][] = [
  ["square", "Square post 1080×1080"],
  ["portrait", "Portrait post 1080×1350"],
  ["story", "Story / Reel 1080×1920"],
  ["banner", "Banner 1200×628"],
  ["landscape", "YouTube 1280×720"],
];

function Drop({ projectId, folder, label, onDone }: { projectId: string; folder: "references" | "products"; label: string; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function up(list: FileList | File[]) {
    const arr = Array.from(list);
    if (!arr.length) return;
    setBusy(true);
    setMsg("");
    const fd = new FormData();
    arr.forEach((f) => fd.append("file", f));
    fd.append("folder", folder);
    try {
      const r = await fetch(withBase(`/api/projects/${projectId}/upload`), { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Upload failed");
      setMsg(`Saved ${j.saved.length} file(s)${j.failed?.length ? `. Skipped: ${j.failed.join("; ")}` : ""}`);
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Upload failed");
    }
    setBusy(false);
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void up(e.dataTransfer.files); }}
      onClick={() => ref.current?.click()}
      className={`cursor-pointer rounded-lg border-2 border-dashed px-4 py-5 text-center text-sm ${over ? "border-[var(--accent)] bg-orange-50 dark:bg-orange-950/20" : "border-zinc-300 dark:border-zinc-700"}`}
    >
      <div className="font-medium">{busy ? "Uploading…" : label}</div>
      <div className="text-xs text-zinc-500">Images up to 10 MB, videos (MP4, WebM, MOV) up to 100 MB. Drag &amp; drop or click.</div>
      {msg && <div className="mt-1 text-xs text-emerald-700">{msg}</div>}
      <input ref={ref} type="file" multiple hidden accept="image/*,video/*,.pdf,.svg" onChange={(e) => e.target.files && up(e.target.files)} />
    </div>
  );
}

export default function CreativePanel({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<{ id: string; label: string } | null>(null);
  const [kind, setKind] = useState<"image" | "video" | "both">("image");
  const [zoom, setZoom] = useState<Item | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  const load = useCallback(() => {
    api<Data>(`/api/projects/${projectId}/creative`).then(setD).catch(() => {});
  }, [projectId]);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const src = (p: string) => withBase(`/api/projects/${projectId}/asset?path=${encodeURIComponent(p)}`);

  async function start(body: Record<string, unknown>, label: string) {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ runId: string }>(`/api/projects/${projectId}/creative/start`, "POST", body);
      setRun({ id: r.runId, label });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
    setBusy(false);
  }

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = e.currentTarget;
    const v = (k: string) => (f.elements.namedItem(k) as HTMLInputElement).value.trim();
    await start({ mode: "create", kind, product: v("product") || undefined, title: v("title"), specs: v("specs"), notes: v("notes"), size: v("size"), seconds: Number(v("seconds")) || 10 }, "Creating your " + (kind === "both" ? "image and video" : kind));
  }

  async function remove(p: string) {
    if (!confirm(`Delete ${p}?`)) return;
    const r = await fetch(src(p), { method: "DELETE" });
    if (r.ok) load();
    else setError((await r.json().catch(() => ({}))).error ?? "Delete failed");
  }

  const media = (it: Item, big = false) =>
    it.kind === "image" ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src(it.path)} alt={it.path} className={big ? "max-h-[85vh] max-w-full rounded-lg" : "h-36 w-full bg-zinc-100 object-contain dark:bg-zinc-900"} />
    ) : it.kind === "video" ? (
      <video src={src(it.path)} controls={big} autoPlay={big} muted={!big} preload="metadata" className={big ? "max-h-[85vh] max-w-full rounded-lg" : "h-36 w-full bg-black object-contain"} />
    ) : (
      <div className="flex h-36 items-center justify-center bg-zinc-100 text-3xl text-zinc-400 dark:bg-zinc-900" aria-hidden>▤</div>
    );

  if (!d) return <p className="text-sm text-zinc-500">Loading…</p>;
  return (
    <div className="space-y-6">
      {run && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500 bg-emerald-50 p-3 text-sm dark:bg-emerald-950/30">
          <span className="animate-pulse">●</span> {run.label}… new files appear in Outputs below as the team finishes them.
          <Link href={`/runs/${run.id}`} className="ml-auto underline">Watch the team live</Link>
        </div>
      )}
      {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-1 font-medium">References <span className="text-xs font-normal text-zinc-500">your brand designs &amp; videos</span></h2>
        <p className="mb-3 text-sm text-zinc-500">Save the creative work that defines your brand: past posts, ads, logos, packaging, brand videos. The studio reads them once and writes a brand guide (colours, fonts, layouts, tone, video pacing), then makes every new design and video in that style.</p>
        {canEdit && <Drop projectId={projectId} folder="references" label="Drop your brand designs and videos here" onDone={load} />}
        {d.references.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">No references yet.</p>
        ) : (
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {d.references.map((it) => (
              <li key={it.path} className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
                <button onClick={() => it.kind !== "file" && setZoom(it)} className="block w-full">{media(it)}</button>
                <div className="flex items-center justify-between gap-1 px-2 py-1 text-xs">
                  <span className="truncate" title={it.path}>{it.path.replace("references/", "")}</span>
                  {canEdit && <button onClick={() => remove(it.path)} className="text-red-600" aria-label={`Delete ${it.path}`}>✕</button>}
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Brand guide</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] ${d.guide.exists ? "bg-emerald-100 text-emerald-800" : "bg-zinc-200 text-zinc-600"}`}>{d.guide.exists ? `ready · updated ${new Date(d.guide.mtime ?? 0).toLocaleString()}` : "not created yet"}</span>
            <span className="ml-auto flex gap-2">
              {d.guide.exists && <button onClick={() => setShowGuide((s) => !s)} className="text-xs underline">{showGuide ? "Hide" : "Read"} guide</button>}
              {canEdit && <button disabled={busy || d.references.length === 0} onClick={() => start({ mode: "guide" }, "Studying your references and writing the brand guide")} className={btn}>{d.guide.exists ? "Rebuild guide" : "Build brand guide"}</button>}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-500">Saved as <code>brand/brand-guide.md</code>. You can edit it by hand in the Code editor; the team always follows the latest version. It is also built automatically the first time you create something.</p>
          {showGuide && d.guide.text && <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-white p-3 text-xs dark:bg-zinc-950">{d.guide.text}</pre>}
        </div>
      </section>

      {canEdit && (
        <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <h2 className="mb-1 font-medium">Create something new</h2>
          <p className="mb-3 text-sm text-zinc-500">Give a product image, a title and the specs. The studio designs it in your brand style, checks its own work, and puts the result in Outputs.</p>
          <form onSubmit={create} className="space-y-3">
            <div className="flex flex-wrap gap-2 text-sm">
              {([["image", "🖼 Image"], ["video", "🎬 Video"], ["both", "Both"]] as const).map(([k, l]) => (
                <label key={k} className={`cursor-pointer rounded-full border px-3 py-1 ${kind === k ? "border-[var(--accent)] bg-orange-50 text-[var(--accent)] dark:bg-orange-950/30" : "border-zinc-300 dark:border-zinc-700"}`}>
                  <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
                  {l}
                </label>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <select name="size" defaultValue="square" className={input}>{SIZES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              {kind !== "image" ? <input name="seconds" type="number" min={3} max={30} defaultValue={10} className={input} title="Video length in seconds" placeholder="Video length (seconds)" /> : <input name="seconds" type="hidden" value="10" />}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Product image</label>
              <Drop projectId={projectId} folder="products" label="Drop a product image here (or pick one below)" onDone={load} />
              <select name="product" defaultValue="" className={input + " mt-2"}>
                <option value="">No product image / let the team choose</option>
                {d.products.filter((p) => p.kind === "image").map((p) => <option key={p.path} value={p.path}>{p.path}</option>)}
              </select>
            </div>
            <input name="title" placeholder="Product title / headline (e.g. CloudRunner Pro)" className={input} />
            <textarea name="specs" rows={3} placeholder="Specs and key points (price, sizes, materials, offer, call to action…)" className={input} />
            <textarea name="notes" rows={2} placeholder="Anything else (mood, season, target audience, text language…)" className={input} />
            <button disabled={busy} className={btn}>{busy ? "Starting…" : "Create"}</button>
          </form>
        </section>
      )}

      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-3 font-medium">Outputs <span className="text-xs font-normal text-zinc-500">images &amp; videos the studio made</span></h2>
        {d.outputs.length === 0 ? (
          <p className="text-sm text-zinc-500">Nothing created yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {d.outputs.map((it) => (
              <li key={it.path} className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
                <button onClick={() => setZoom(it)} className="relative block w-full">
                  {media(it)}
                  {it.kind === "video" && <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 text-[10px] text-white">▶ video</span>}
                </button>
                <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs">
                  <span className="truncate" title={it.path}>{it.path.replace("outputs/", "")}</span>
                  <span className="flex shrink-0 gap-2">
                    <a href={src(it.path)} download={it.path.split("/").pop()} className="underline">save</a>
                    {canEdit && <button onClick={() => remove(it.path)} className="text-red-600" aria-label={`Delete ${it.path}`}>✕</button>}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {zoom && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4" onClick={() => setZoom(null)}>
          <div onClick={(e) => e.stopPropagation()} className="relative">
            {media(zoom, true)}
            <button data-paper onClick={() => setZoom(null)} className="absolute -top-3 -right-3 rounded-full bg-white px-2 py-0.5 text-sm text-black shadow" aria-label="Close">✕</button>
          </div>
        </div>
      )}
    </div>
  );
}
