"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client";

type Result = { added: number; skipped: string[]; bad: string[]; extra: number; cycle: { state: "started"; runId: string } | { state: "queued" } | { state: "failed"; error: string } | null };

/** Paste websites; the team finds their weak points and emails them. */
export default function AddWebsites({ projectId, onAdded }: { projectId: string; onAdded: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const r = await api<Result>(`/api/projects/${projectId}/leads`, "POST", { websites: text });
      setResult(r);
      if (r.added) setText("");
      onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add");
    }
    setBusy(false);
  }

  return (
    <section className="rounded-lg border border-line">
      <h2 className="font-medium">Add websites yourself</h2>
      <p className="mt-1 text-xs text-zinc-500">One website per line. You can add an email and a business name on the same line. The team checks each site, writes down its weak points and emails them (you approve each email unless Auto mode is on). Up to 20 at a time.</p>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label="Websites" placeholder={"example.ca\nanother-shop.com info@another-shop.com Another Shop"} className="w-full resize-y rounded-lg border border-line px-3 py-2 font-mono text-sm" />
        <button disabled={busy || !text.trim()} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">{busy ? "Adding…" : "Check these websites and write to them"}</button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
      {result && (
        <div role="status" className="mt-2 space-y-1 text-sm">
          <p className="text-emerald-600">
            Added {result.added} website{result.added === 1 ? "" : "s"}.{" "}
            {result.cycle?.state === "started" && <Link href={`/runs/${result.cycle.runId}`} className="font-medium text-accent underline">The team started: watch live</Link>}
            {result.cycle?.state === "queued" && "The team is busy; it starts on these right after the current task."}
          </p>
          {result.cycle?.state === "failed" && <p className="text-amber-600">Saved, but the team could not start yet: {result.cycle.error}</p>}
          {!!result.skipped.length && <p className="text-xs text-zinc-500">Skipped: {result.skipped.join(", ")}</p>}
          {!!result.bad.length && <p className="text-xs text-amber-600">Not a website: {result.bad.join(" · ")}</p>}
          {!!result.extra && <p className="text-xs text-amber-600">{result.extra} more were left out; add them in a second batch.</p>}
        </div>
      )}
    </section>
  );
}
