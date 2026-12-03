"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import Avatar from "./Avatar";

type Person = { id: string; name: string; persona: string; role: string; parentId: string | null };
type Meeting = { id: string; topic: string; convener: string; status: string; live: boolean; decision: string | null; createdAt: string };

const input = "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900";

export default function MeetingsPanel({ projectId, people, canEdit }: { projectId: string; people: Person[]; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<Meeting[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<Meeting[]>(`/api/projects/${projectId}/meetings`).then(setRows).catch(() => {});
  }, [projectId]);
  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const subtree = (id: string): string[] => [id, ...people.filter((p) => p.parentId === id).flatMap((p) => subtree(p.id))];
  const heads = people.filter((p) => people.some((c) => c.parentId === p.id));

  async function start(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = e.currentTarget;
    const v = (k: string) => (f.elements.namedItem(k) as HTMLInputElement).value.trim();
    if (!picked.size) return setError("Pick at least one person for the meeting.");
    setBusy(true);
    setError("");
    try {
      const m = await api<{ id: string }>(`/api/projects/${projectId}/meetings`, "POST", {
        topic: v("topic"), agenda: v("agenda") || undefined, participantIds: [...picked].slice(0, 8), kickoff: (f.elements.namedItem("kickoff") as HTMLInputElement).checked,
      });
      router.push(`/meetings/${m.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {canEdit && (
        <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <h2 className="mb-1 font-medium">Start a meeting</h2>
          <p className="mb-3 text-sm text-zinc-500">Pick who should be in the room (up to 8). You can type or talk, attach files, share your screen, and they can show you references too. Let them discuss among themselves, then end it for the decision and action items.</p>
          <form onSubmit={start} className="space-y-3">
            <input name="topic" required minLength={3} placeholder="Topic (e.g. SEO plan for the new website)" className={input} />
            <textarea name="agenda" rows={2} placeholder="Agenda or questions (optional)" className={input} />
            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium">Who joins?</span>
                <select value="" onChange={(e) => { const v = e.target.value; if (v) setPicked((s) => new Set([...s, ...subtree(v)].slice(0, 8))); }} className="rounded-md border border-zinc-300 bg-transparent px-2 py-1">
                  <option value="">Add a whole team…</option>
                  {heads.map((h) => <option key={h.id} value={h.id}>{h.persona || h.name}&apos;s team ({subtree(h.id).length})</option>)}
                </select>
                <button type="button" onClick={() => setPicked(new Set())} className="underline">clear</button>
                <span className="text-zinc-500">{picked.size}/8 selected</span>
              </div>
              <ul className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-zinc-200 p-2 sm:grid-cols-2 dark:border-zinc-800">
                {people.map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-900">
                      <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} disabled={!picked.has(p.id) && picked.size >= 8} />
                      <Avatar name={p.persona || p.name} size={22} />
                      <span>{p.persona || p.name}</span>
                      <span className="truncate text-xs text-zinc-500">{p.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input name="kickoff" type="checkbox" defaultChecked /> They start discussing the topic right away
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button disabled={busy} className={btn}>{busy ? "Starting…" : "Start meeting"}</button>
          </form>
        </section>
      )}

      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-3 font-medium">Meetings</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-zinc-500">No meetings yet. Agents can also call meetings themselves when &ldquo;Team meetings&rdquo; is on in Automation.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((m) => (
              <li key={m.id}>
                <Link href={`/meetings/${m.id}`} className="block rounded-lg border border-zinc-200 p-3 text-sm hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{m.topic}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${m.status === "OPEN" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{m.status === "OPEN" ? "in progress" : "ended"}</span>
                    {!m.live && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] dark:bg-zinc-800">called by agents</span>}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-500">{m.convener} · {new Date(m.createdAt).toLocaleString()}</div>
                  {m.decision && <div className="mt-1 line-clamp-2 text-xs text-zinc-600 dark:text-zinc-400">{m.decision}</div>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
