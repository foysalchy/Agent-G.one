"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

type Item = {
  kind: "CRITICAL" | "MEETING";
  id: string;
  runId: string | null;
  at: string;
  agent: string;
  title: string;
  detail: string;
  status: string;
  decidedBy: string | null;
};

const STATUS: Record<string, string> = {
  AUTO_APPROVED: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  APPROVED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  REJECTED: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  PENDING: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
};

export default function Timeline({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<Item[] | null>(null);

  useEffect(() => {
    const load = () => api<Item[]>(`/api/projects/${projectId}/timeline`).then(setItems).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [projectId]);

  return (
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <h2 className="mb-1 font-medium">Chairman timeline</h2>
      <p className="mb-3 text-sm text-zinc-500">Critical actions (including ones done without asking you in auto mode) and meeting decisions.</p>
      {items === null ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-zinc-500">Nothing yet.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.kind + i.id} className="rounded-md border border-zinc-200 p-3 text-sm dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{i.kind === "MEETING" ? "Meeting" : "Critical action"}</span>
                <span className="text-zinc-500">{i.agent}</span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${STATUS[i.status] ?? "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"}`}>
                  {i.status === "AUTO_APPROVED" ? "AUTO-APPROVED (no permission asked)" : i.status}
                </span>
                <span className="ml-auto text-xs text-zinc-400">{new Date(i.at).toLocaleString()}</span>
              </div>
              <div className="mt-1">{i.title}</div>
              <div className="whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">{i.detail}</div>
              <div className="mt-1 flex gap-3 text-xs">
                {i.kind === "MEETING" && <Link href={`/meetings/${i.id}`} className="underline">Open transcript</Link>}
                {i.runId && <Link href={`/runs/${i.runId}`} className="underline">View run</Link>}
                {i.decidedBy && <span className="text-zinc-500">decided by {i.decidedBy}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
