"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

export type Status = "running" | "waiting" | "problem" | "done" | "idle";
export type Item = { id: string; at: string; kind: string; agentId: string | null; runId: string | null; text: string };
export type Working = { agentId: string; runId: string; task: string; since: string };
export type Usage = { tokens: number; costUsd: number };

export const STATUS: Record<Status, { label: string; dot: string; chip: string }> = {
  running: { label: "Running", dot: "bg-emerald-500", chip: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" },
  waiting: { label: "Waiting for you", dot: "bg-amber-400", chip: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  problem: { label: "Problem", dot: "bg-rose-500", chip: "bg-rose-500/15 text-rose-600 dark:text-rose-300" },
  done: { label: "Done today", dot: "bg-sky-400", chip: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  idle: { label: "Idle", dot: "bg-zinc-400", chip: "bg-zinc-500/15 text-zinc-500 dark:text-zinc-400" },
};

type Data = { items: Item[]; working: Working[]; usage: Record<string, Usage>; waiting: string[]; at: number };

/** Live picture of who is doing what, built only from recorded events. */
export function useTeamStatus(projectId: string, agents: { id: string; name: string }[]) {
  const [data, setData] = useState<Data>({ items: [], working: [], usage: {}, waiting: [], at: 0 });

  const reload = useCallback(() => {
    Promise.all([
      api<{ items: Item[]; working: Working[] }>(`/api/projects/${projectId}/activity?limit=300`),
      api<Record<string, Usage>>(`/api/projects/${projectId}/usage`),
      api<{ status: string; agentName: string }[]>(`/api/projects/${projectId}/approvals`),
    ])
      .then(([a, usage, ap]) => setData({ items: a.items, working: a.working, usage, waiting: ap.filter((x) => x.status === "PENDING").map((x) => x.agentName), at: Date.now() }))
      .catch(() => {});
  }, [projectId]);

  useEffect(() => {
    reload();
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [reload]);

  const status: Record<string, Status> = {};
  for (const a of agents) {
    const last = data.items.find((i) => i.agentId === a.id); // newest first
    const recent = !!last && data.at - new Date(last.at).getTime() < 86_400_000;
    status[a.id] = data.waiting.includes(a.name)
      ? "waiting"
      : data.working.some((w) => w.agentId === a.id)
        ? "running"
        : recent && last.kind === "ERROR"
          ? "problem"
          : recent && (last.kind === "DONE" || last.kind === "REPORT")
            ? "done"
            : "idle";
  }
  const counts: Record<Status, number> = { running: 0, waiting: 0, problem: 0, done: 0, idle: 0 };
  for (const s of Object.values(status)) counts[s]++;

  return { ...data, status, counts, reload };
}

export type Team = ReturnType<typeof useTeamStatus>;
