"use client";

import Link from "next/link";
import { useState } from "react";
import { withBase } from "@/lib/basePath";

const input = "w-full rounded-lg border border-line px-3.5 py-2.5 text-sm";

type Result = { folder: string; start: { state: "started"; runId: string } | { state: "queued" } | { state: "failed"; error: string } };

/** "The meeting is done": give the client's project to the CEO. */
export default function ClientHandover({ projectId, client = "", leadId, taskId, onDone, onClose }: { projectId: string; client?: string; leadId?: string; taskId?: string; onDone: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    if (leadId) form.set("leadId", leadId);
    if (taskId) form.set("taskId", taskId);
    try {
      const res = await fetch(withBase(`/api/projects/${projectId}/client-project`), { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Failed (${res.status})`);
      setResult(data as Result);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
    setBusy(false);
  }

  if (result) {
    const s = result.start;
    return (
      <div role="status" className="mt-3 rounded-lg border border-line p-3 text-sm">
        {s.state === "started" && <p>The CEO has the project and the team is working. <Link href={`/runs/${s.runId}`} className="text-accent underline">Watch them</Link></p>}
        {s.state === "queued" && <p>Saved. The team is busy and will start as soon as it is free.</p>}
        {s.state === "failed" && <p className="text-red-500">Saved, but the team cannot start yet: {s.error} It starts by itself once this is fixed.</p>}
        <p className="mt-1 text-xs text-zinc-500">Files are in {result.folder}/. When the team is done, a task to review and deliver appears here.</p>
        <button type="button" onClick={onClose} className="mt-2 text-accent underline">Close</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-lg border border-line p-3">
      <input name="client" required defaultValue={client} placeholder="Client name" aria-label="Client name" maxLength={100} className={input} />
      <textarea name="requirements" required rows={6} maxLength={12000} placeholder="What was agreed in the meeting and what to build" aria-label="Requirements" className={input} />
      <div className="grid gap-3 sm:grid-cols-2">
        <input name="price" placeholder="Agreed price (optional)" aria-label="Agreed price" maxLength={200} className={input} />
        <input name="deadline" placeholder="Deadline (optional)" aria-label="Deadline" maxLength={200} className={input} />
      </div>
      <label className="block text-sm">
        <span className="mb-1 block text-zinc-500">Files from the client (optional; text and images are read best)</span>
        <input name="file" type="file" multiple />
      </label>
      {error && <p role="alert" className="break-words text-sm text-red-500">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Handing over…" : "Give to CEO"}</button>
        <button type="button" onClick={onClose} className="rounded-lg border border-line px-4 py-2 text-sm">Cancel</button>
      </div>
    </form>
  );
}
