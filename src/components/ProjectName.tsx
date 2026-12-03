"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";

/** Project title with a rename button (owner/admin). */
export default function ProjectName({ projectId, initial, canManage }: { projectId: string; initial: string; canManage: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(initial);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const next = draft?.trim();
    if (!next) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ name: string }>(`/api/projects/${projectId}`, "PATCH", { name: next });
      setName(r.name);
      setDraft(null);
      router.refresh(); // the rest of the page shows the new name too
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename");
    }
    setBusy(false);
  }

  if (draft !== null)
    return (
      <form onSubmit={save} onKeyDown={(e) => e.key === "Escape" && setDraft(null)} className="mt-2 space-y-1.5">
        <input autoFocus value={draft} maxLength={80} onChange={(e) => setDraft(e.target.value)} aria-label="Project name" className="w-full rounded-lg border border-line px-2.5 py-1.5 text-sm" />
        <div className="flex gap-2">
          <button disabled={busy || !draft.trim()} className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">{busy ? "Saving…" : "Save"}</button>
          <button type="button" onClick={() => setDraft(null)} className="rounded-md border border-line px-3 py-1.5 text-xs">Cancel</button>
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
      </form>
    );

  return (
    <div className="mt-2 flex items-center gap-2">
      <h1 className="min-w-0 truncate text-xl" title={name}>{name}</h1>
      {canManage && (
        <button type="button" onClick={() => { setError(""); setDraft(name); }} className="shrink-0 rounded-md border border-line px-2 py-0.5 text-[11px] text-zinc-500 hover:text-accent">Rename</button>
      )}
    </div>
  );
}
