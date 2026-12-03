"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

export type ApprovalRow = {
  id: string;
  runId: string;
  agentName: string;
  action: string;
  details: string;
  status: string;
  createdAt: string;
};

/** Pending approvals with approve/reject buttons for the Chairman. Polls while mounted. */
export function PendingApprovals({ projectId, runId, canManage }: { projectId: string; runId?: string; canManage: boolean }) {
  const [rows, setRows] = useState<ApprovalRow[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<ApprovalRow[]>(`/api/projects/${projectId}/approvals`)
      .then((all) => setRows(all.filter((a) => a.status === "PENDING" && (!runId || a.runId === runId))))
      .catch(() => {});
  }, [projectId, runId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [load]);

  async function decide(id: string, decision: "APPROVE" | "REJECT") {
    setError("");
    try {
      await api(`/api/approvals/${id}`, "POST", { decision });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  if (!rows.length) return null;
  return (
    <section className="rounded-lg border border-amber-500 bg-amber-50 p-4 dark:bg-amber-950/30">
      <h2 className="mb-2 font-medium">Waiting for your approval ({rows.length})</h2>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      <ul className="space-y-2">
        {rows.map((a) => (
          <li key={a.id} className="rounded-md border border-amber-300 bg-white p-3 text-sm dark:border-amber-800 dark:bg-zinc-900">
            <div className="font-medium">{a.agentName}: {a.action}</div>
            <div className="mt-1 whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">{a.details}</div>
            {canManage ? (
              <div className="mt-2 flex gap-2">
                <button onClick={() => decide(a.id, "APPROVE")} className="rounded-md bg-emerald-600 px-3 py-1 text-white">Approve</button>
                <button onClick={() => decide(a.id, "REJECT")} className="rounded-md border border-red-400 px-3 py-1 text-red-600">Reject</button>
              </div>
            ) : (
              <p className="mt-2 text-xs text-zinc-500">Only the Chairman (owner/admin) can decide.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type Settings = { autoMode: boolean; meetingsEnabled: boolean; browserEnabled: boolean; runTokenLimit: number };

export default function ProjectSettings({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const router = useRouter();
  const [s, setS] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);

  async function deleteProject() {
    if (!confirm("Delete this project and ALL its data (agents, runs, chat, files)? This cannot be undone.")) return;
    setError("");
    setDeleting(true);
    try {
      await api(`/api/projects/${projectId}`, "DELETE");
      router.push("/");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete project");
      setDeleting(false);
    }
  }

  useEffect(() => {
    api<Settings>(`/api/projects/${projectId}`).then(setS).catch((e) => setError(e.message));
  }, [projectId]);

  async function toggle(key: "autoMode" | "meetingsEnabled" | "browserEnabled") {
    if (!s) return;
    setError("");
    try {
      setS(await api<Settings>(`/api/projects/${projectId}`, "PATCH", { [key]: !s[key] }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  const row = (key: "autoMode" | "meetingsEnabled" | "browserEnabled", title: string, desc: string) => (
    <label className="flex items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-zinc-500">{desc}</span>
      </span>
      <input type="checkbox" className="mt-1 h-4 w-4" checked={!!s?.[key]} disabled={!canManage || !s} onChange={() => toggle(key)} />
    </label>
  );

  return (
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <h2 className="mb-1 font-medium">Chairman settings</h2>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-start justify-between gap-4 py-2">
        <span>
          <span className="block text-sm font-medium">Run token limit</span>
          <span className="block text-xs text-zinc-500">Stops a run that uses more than this many tokens. <b>0 = no limit</b> (default). Use it only as a safety net against runaway cost; a limit can stop real work half way.</span>
        </span>
        <input
          key={s?.runTokenLimit ?? 0}
          type="number"
          min={0}
          step={100000}
          defaultValue={s?.runTokenLimit ?? 0}
          disabled={!canManage || !s}
          onBlur={(e) => {
            const n = Math.max(0, Math.round(Number(e.target.value) || 0));
            if (s && n !== s.runTokenLimit) api<Settings>(`/api/projects/${projectId}`, "PATCH", { runTokenLimit: n }).then(setS).catch((er) => setError(er.message));
          }}
          className="w-32 rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
      </div>
      {row("meetingsEnabled", "Team meetings", "Agents hold a meeting (and you can join) when a decision needs discussion.")}
      {row("browserEnabled", "Browser access (QA testing)", "Agents may open the project in a real browser, find errors and fix them. Only the project's own files are reachable; external sites are blocked.")}
      {row("autoMode", "Auto mode (sleep mode)", "Agents approve critical actions themselves without asking you. Every one is recorded in the timeline below.")}
      {s?.autoMode && <p className="mt-1 text-xs text-amber-600">Auto mode is ON: critical actions run without your permission. Spending is still capped per run.</p>}
      {!canManage && <p className="mt-1 text-xs text-zinc-500">Only the Chairman (owner/admin) can change these.</p>}
      {canManage && (
        <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <div className="flex items-center justify-between gap-4">
            <div>
              <span className="block text-sm font-medium text-red-600 dark:text-red-400">Delete project</span>
              <span className="block text-xs text-zinc-500">Permanently deletes this project, all runs, chat history, agents, and files.</span>
            </div>
            <button
              type="button"
              disabled={deleting}
              onClick={deleteProject}
              className="shrink-0 rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? "Deleting…" : "Delete project"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
