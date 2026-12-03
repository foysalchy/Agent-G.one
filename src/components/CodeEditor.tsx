"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { php } from "@codemirror/lang-php";
import { api } from "@/lib/client";
import { withBase } from "@/lib/basePath";

const CodeMirror = dynamic(() => import("@uiw/react-codemirror"), { ssr: false, loading: () => <p className="p-4 text-sm text-zinc-500">Loading editor…</p> });

type Entry = { path: string; type: "file" | "dir"; size: number; mtime: number };
type Tab = { path: string; content: string; saved: string; mtime: number; binary: boolean; changedOnDisk?: boolean };
type Node = { name: string; path: string; type: "file" | "dir"; children: Node[] };

const IMG = /\.(png|jpe?g|gif|webp|svg|ico)$/i;
const VID = /\.(mp4|webm|mov|m4v)$/i;
const HTML = /\.html?$/i;

function langOf(path: string): Extension[] {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (["js", "mjs", "cjs", "jsx"].includes(ext)) return [javascript({ jsx: true })];
  if (["ts", "tsx"].includes(ext)) return [javascript({ jsx: true, typescript: true })];
  if (["html", "htm", "vue", "svelte"].includes(ext)) return [html()];
  if (["css", "scss"].includes(ext)) return [css()];
  if (ext === "json") return [json()];
  if (["md", "markdown"].includes(ext)) return [markdown()];
  if (ext === "py") return [python()];
  if (ext === "php") return [php()];
  return [];
}

function buildTree(entries: Entry[]): Node[] {
  const root: Node = { name: "", path: "", type: "dir", children: [] };
  const dirs = new Map<string, Node>([["", root]]);
  const sorted = [...entries].sort((a, b) => a.path.localeCompare(b.path));
  for (const e of sorted) {
    const parts = e.path.split("/");
    const parent = dirs.get(parts.slice(0, -1).join("/")) ?? root;
    const n: Node = { name: parts.at(-1)!, path: e.path, type: e.type, children: [] };
    parent.children.push(n);
    if (e.type === "dir") dirs.set(e.path, n);
  }
  const order = (n: Node) => {
    n.children.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
    n.children.forEach(order);
  };
  order(root);
  return root.children;
}

const icon = (n: Node, open: boolean) => (n.type === "dir" ? (open ? "▾" : "▸") : IMG.test(n.name) ? "▣" : "·");

export default function CodeEditor({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [preview, setPreview] = useState<{ url: string; n: number } | null>(null);
  const [dark] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const tabsRef = useRef<Tab[]>([]);
  const activeRef = useRef<string | null>(null);

  useEffect(() => {
    tabsRef.current = tabs;
    activeRef.current = active;
  }, [tabs, active]);

  const loadTree = useCallback(() => {
    api<Entry[]>(`/api/projects/${projectId}/fs`)
      .then((list) => {
        setEntries(list);
        // pick up changes made on disk (for example by a team member) in files that are open
        const byPath = new Map(list.map((e) => [e.path, e]));
        setTabs((cur) =>
          cur.map((t) => {
            const e = byPath.get(t.path);
            if (e && e.mtime > t.mtime + 2 && !t.changedOnDisk) return { ...t, changedOnDisk: true };
            return t;
          }),
        );
      })
      .catch(() => {});
  }, [projectId]);

  useEffect(() => {
    loadTree();
    const t = setInterval(loadTree, 6000);
    return () => clearInterval(t);
  }, [loadTree]);

  // clean tabs reload silently when the file changed on disk
  useEffect(() => {
    const stale = tabs.filter((t) => t.changedOnDisk && t.content === t.saved);
    for (const t of stale) {
      api<{ content: string; mtime: number; binary: boolean }>(`/api/projects/${projectId}/fs/file?path=${encodeURIComponent(t.path)}`)
        .then((f) => setTabs((cur) => cur.map((x) => (x.path === t.path ? { ...x, content: f.content, saved: f.content, mtime: f.mtime, changedOnDisk: false } : x))))
        .catch(() => {});
    }
  }, [tabs, projectId]);

  const tree = useMemo(() => buildTree(entries), [entries]);
  const cur = tabs.find((t) => t.path === active) ?? null;

  async function openFile(path: string) {
    setError("");
    setActive(path);
    if (tabsRef.current.some((t) => t.path === path)) return;
    if (IMG.test(path) || VID.test(path)) {
      setTabs((c) => [...c, { path, content: "", saved: "", mtime: 0, binary: true }]);
      return;
    }
    try {
      const f = await api<{ content: string; mtime: number; binary: boolean }>(`/api/projects/${projectId}/fs/file?path=${encodeURIComponent(path)}`);
      setTabs((c) => [...c, { path, content: f.content, saved: f.content, mtime: f.mtime, binary: f.binary }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open file");
      setActive(null);
    }
  }

  async function save(force = false) {
    const t = tabsRef.current.find((x) => x.path === activeRef.current);
    if (!t || t.binary || !canEdit) return;
    setError("");
    try {
      const r = await api<{ mtime: number }>(`/api/projects/${projectId}/fs/file`, "PUT", { path: t.path, content: t.content, baseMtime: t.mtime, force });
      setTabs((c) => c.map((x) => (x.path === t.path ? { ...x, saved: t.content, mtime: r.mtime, changedOnDisk: false } : x)));
      setMsg(`Saved ${t.path}`);
      setPreview((p) => (p ? { ...p, n: p.n + 1 } : p));
      loadTree();
    } catch (e) {
      const m = e instanceof Error ? e.message : "Save failed";
      if (/changed by someone else/.test(m) && confirm(`${m}\n\nOverwrite their version with yours?`)) return save(true);
      setError(m);
    }
  }

  async function reload(path: string) {
    const f = await api<{ content: string; mtime: number; binary: boolean }>(`/api/projects/${projectId}/fs/file?path=${encodeURIComponent(path)}`);
    setTabs((c) => c.map((x) => (x.path === path ? { ...x, content: f.content, saved: f.content, mtime: f.mtime, changedOnDisk: false } : x)));
  }

  function closeTab(path: string) {
    const t = tabs.find((x) => x.path === path);
    if (t && t.content !== t.saved && !confirm(`${path} has unsaved changes. Close without saving?`)) return;
    const rest = tabs.filter((x) => x.path !== path);
    setTabs(rest);
    if (active === path) setActive(rest.at(-1)?.path ?? null);
  }

  const baseDir = () => {
    const e = entries.find((x) => x.path === selected);
    if (!selected) return "";
    return e?.type === "dir" ? selected : selected.split("/").slice(0, -1).join("/");
  };

  async function op(body: { op: string; path: string; to?: string }) {
    setError("");
    try {
      await api(`/api/projects/${projectId}/fs/op`, "POST", body);
      loadTree();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
      return false;
    }
  }

  async function create(kind: "newfile" | "mkdir") {
    const name = prompt(kind === "newfile" ? "New file name (e.g. about.html or css/theme.css):" : "New folder name:");
    if (!name?.trim()) return;
    const dir = baseDir();
    const p = `${dir ? dir + "/" : ""}${name.trim().replace(/^\/+/, "")}`;
    if (await op({ op: kind, path: p })) {
      if (dir) setOpen((s) => new Set(s).add(dir));
      if (kind === "newfile") void openFile(p);
    }
  }

  async function rename(n: Node) {
    const to = prompt("Rename / move to:", n.path);
    if (!to || to === n.path) return;
    if (await op({ op: "rename", path: n.path, to: to.trim() })) {
      setTabs((c) => c.map((t) => (t.path === n.path ? { ...t, path: to.trim() } : t.path.startsWith(n.path + "/") ? { ...t, path: to.trim() + t.path.slice(n.path.length) } : t)));
      if (active === n.path) setActive(to.trim());
    }
  }

  async function remove(n: Node) {
    if (!confirm(`Delete ${n.type === "dir" ? "folder" : "file"} "${n.path}"${n.type === "dir" ? " and everything inside it" : ""}? This cannot be undone.`)) return;
    if (await op({ op: "delete", path: n.path })) {
      setTabs((c) => c.filter((t) => t.path !== n.path && !t.path.startsWith(n.path + "/")));
      if (active && (active === n.path || active.startsWith(n.path + "/"))) setActive(null);
    }
  }

  async function togglePreview() {
    if (preview) return setPreview(null);
    if (!cur) return;
    try {
      const r = await api<{ base: string }>(`/api/projects/${projectId}/fs/preview`);
      setPreview({ url: r.base + cur.path, n: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Preview failed");
    }
  }

  async function openNewTab() {
    if (!cur) return;
    const r = await api<{ base: string }>(`/api/projects/${projectId}/fs/preview`);
    window.open(r.base + cur.path, "_blank");
  }

  function renderNode(n: Node, depth: number): React.ReactNode {
    const isOpen = open.has(n.path);
    const sel = selected === n.path;
    return (
      <li key={n.path}>
        <div
          className={`group flex items-center gap-1 rounded px-1 py-0.5 text-sm ${sel ? "bg-zinc-200 dark:bg-zinc-800" : "hover:bg-zinc-100 dark:hover:bg-zinc-900"} ${active === n.path ? "font-medium" : ""}`}
          style={{ paddingLeft: depth * 12 + 4 }}
        >
          <button
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            onClick={() => {
              setSelected(n.path);
              if (n.type === "dir") setOpen((s) => { const x = new Set(s); if (x.has(n.path)) x.delete(n.path); else x.add(n.path); return x; });
              else void openFile(n.path);
            }}
          >
            <span className="w-3 shrink-0 text-center text-zinc-400" aria-hidden>{icon(n, isOpen)}</span>
            <span className="truncate">{n.name}</span>
          </button>
          {canEdit && (
            <span className="hidden shrink-0 gap-1 text-xs text-zinc-400 group-hover:flex">
              <button onClick={() => rename(n)} title="Rename / move" aria-label={`Rename ${n.name}`}>✎</button>
              <button onClick={() => remove(n)} title="Delete" aria-label={`Delete ${n.name}`} className="hover:text-red-600">✕</button>
            </span>
          )}
        </div>
        {n.type === "dir" && isOpen && <ul>{n.children.map((c) => renderNode(c, depth + 1))}</ul>}
      </li>
    );
  }

  const dirty = (t: Tab) => t.content !== t.saved;
  const lines = cur && !cur.binary ? cur.content.split("\n").length : 0;

  return (
    <section className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900">
        <span className="font-medium">Code editor</span>
        <span className="text-zinc-500">{entries.filter((e) => e.type === "file").length} files · edit like VS Code, press Ctrl+S to save</span>
        {msg && <span className="text-emerald-700">{msg}</span>}
      </div>
      {error && <p className="bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

      <div className="grid md:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="border-b border-zinc-200 md:border-b-0 md:border-r dark:border-zinc-800">
          <div className="flex items-center gap-1 border-b border-zinc-200 px-2 py-1.5 text-xs dark:border-zinc-800">
            <span className="mr-auto font-medium uppercase tracking-wide text-zinc-500">Explorer</span>
            {canEdit && <button onClick={() => create("newfile")} title="New file" className="rounded px-1.5 py-0.5 hover:bg-zinc-200 dark:hover:bg-zinc-800">＋ file</button>}
            {canEdit && <button onClick={() => create("mkdir")} title="New folder" className="rounded px-1.5 py-0.5 hover:bg-zinc-200 dark:hover:bg-zinc-800">＋ folder</button>}
            <button onClick={loadTree} title="Refresh" className="rounded px-1.5 py-0.5 hover:bg-zinc-200 dark:hover:bg-zinc-800">↻</button>
          </div>
          <div className="max-h-[70vh] overflow-auto p-1">
            {tree.length === 0 ? <p className="p-3 text-sm text-zinc-500">The project folder is empty. Create a file here, or let the team build something.</p> : <ul>{tree.map((n) => renderNode(n, 0))}</ul>}
          </div>
        </aside>

        <div className="min-w-0">
          {tabs.length > 0 && (
            <div className="flex overflow-x-auto border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
              {tabs.map((t) => (
                <div key={t.path} className={`flex shrink-0 items-center gap-2 border-r border-zinc-200 px-3 py-1.5 text-xs dark:border-zinc-800 ${active === t.path ? "bg-white font-medium dark:bg-zinc-950" : "text-zinc-500"}`}>
                  <button onClick={() => setActive(t.path)} title={t.path}>{t.path.split("/").pop()}{dirty(t) ? " ●" : ""}</button>
                  <button onClick={() => closeTab(t.path)} aria-label={`Close ${t.path}`} className="text-zinc-400 hover:text-zinc-700">✕</button>
                </div>
              ))}
            </div>
          )}

          {!cur ? (
            <div className="flex h-72 items-center justify-center p-6 text-center text-sm text-zinc-500">Pick a file from the explorer to open it.</div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-3 py-1.5 text-xs dark:border-zinc-800">
                <span className="truncate text-zinc-500">{cur.path}</span>
                <span className="ml-auto flex items-center gap-2">
                  {HTML.test(cur.path) && <button onClick={togglePreview} className="rounded border border-zinc-300 px-2 py-1 dark:border-zinc-700">{preview ? "Hide preview" : "Preview"}</button>}
                  {HTML.test(cur.path) && <button onClick={openNewTab} className="rounded border border-zinc-300 px-2 py-1 dark:border-zinc-700">Open in new tab</button>}
                  {canEdit && !cur.binary && <button onClick={() => save()} disabled={!dirty(cur)} className="rounded bg-zinc-900 px-3 py-1 font-medium text-white disabled:opacity-40 dark:bg-white dark:text-zinc-900">Save</button>}
                </span>
              </div>
              {cur.changedOnDisk && dirty(cur) && (
                <div className="flex items-center gap-2 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                  This file was changed by someone else while you were editing.
                  <button onClick={() => reload(cur.path)} className="underline">Discard mine and reload</button>
                </div>
              )}

              {cur.binary ? (
                VID.test(cur.path) ? (
                  <div className="flex max-h-[70vh] items-center justify-center overflow-auto bg-black p-2">
                    <video src={withBase(`/api/projects/${projectId}/asset?path=${encodeURIComponent(cur.path)}`)} controls className="max-h-[62vh] max-w-full" />
                  </div>
                ) : IMG.test(cur.path) ? (
                  <div className="flex max-h-[70vh] items-center justify-center overflow-auto bg-zinc-100 p-4 dark:bg-zinc-900">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={withBase(`/api/projects/${projectId}/asset?path=${encodeURIComponent(cur.path)}`)} alt={cur.path} className="max-h-[60vh] max-w-full" />
                  </div>
                ) : (
                  <p className="p-6 text-sm text-zinc-500">This is a binary file and cannot be edited here. <a className="underline" href={withBase(`/api/projects/${projectId}/asset?path=${encodeURIComponent(cur.path)}`)}>Download it</a>.</p>
                )
              ) : (
                <div className={preview ? "grid lg:grid-cols-2" : ""}>
                  <div className="min-w-0 text-sm">
                    <CodeMirror
                      key={cur.path}
                      value={cur.content}
                      height="62vh"
                      theme={dark ? "dark" : "light"}
                      extensions={[...langOf(cur.path), EditorView.lineWrapping]}
                      editable={canEdit}
                      readOnly={!canEdit}
                      onChange={(v) => setTabs((c) => c.map((x) => (x.path === cur.path ? { ...x, content: v } : x)))}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                          e.preventDefault();
                          void save();
                        }
                      }}
                      basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true, autocompletion: true, bracketMatching: true, closeBrackets: true, indentOnInput: true }}
                    />
                  </div>
                  {preview && (
                    <iframe
                      key={preview.n}
                      title="Preview"
                      src={preview.url}
                      sandbox="allow-scripts allow-forms allow-popups allow-modals"
                      className="h-[62vh] w-full border-t border-zinc-200 bg-white lg:border-l lg:border-t-0 dark:border-zinc-800"
                    />
                  )}
                </div>
              )}
              <div className="flex gap-4 border-t border-zinc-200 bg-zinc-50 px-3 py-1 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                <span>{cur.binary ? "binary" : (cur.path.split(".").pop() ?? "").toUpperCase() || "TEXT"}</span>
                {!cur.binary && <span>{lines} lines</span>}
                <span>{dirty(cur) ? "unsaved changes" : "saved"}</span>
                {!canEdit && <span>read-only (viewer)</span>}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
