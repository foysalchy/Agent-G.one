"use client";

import { useState } from "react";
import type { Step } from "@/lib/setupGuide";

export type Guide = { type: string; name: string; steps: Step[]; left: number; after: string };

/** Numbered "do this next" list. Steps tick themselves off from the project's real settings. */
export default function SetupGuide({ guide, canManage, onGo }: { guide: Guide | null; canManage: boolean; onGo: (tab: string, pack?: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  if (!guide) return <p className="text-sm text-zinc-500">Loading…</p>;
  const next = guide.steps.find((s) => !s.done && !s.optional) ?? guide.steps.find((s) => !s.done);
  const openId = picked ?? next?.id ?? "";
  const done = guide.steps.filter((s) => s.done).length;

  return (
    <section className="rounded-lg border border-line">
      <h2 className="text-lg">Setup guide <span className="text-sm font-normal text-zinc-500">{guide.name}</span></h2>
      <p className="mb-2 text-sm text-zinc-500">{guide.left ? `${guide.left} needed step${guide.left > 1 ? "s" : ""} left. Do them from the top.` : "Everything needed is set up."}</p>
      <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={guide.steps.length} aria-label="Setup progress">
        <div className="h-full bg-accent" style={{ width: `${(done / guide.steps.length) * 100}%` }} />
      </div>
      <ol className="space-y-2">
        {guide.steps.map((s, i) => {
          const open = openId === s.id;
          return (
            <li key={s.id} className={`rounded-lg border ${open ? "border-accent" : "border-line"}`}>
              <button type="button" onClick={() => setPicked(open ? "" : s.id)} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${s.done ? "bg-emerald-600 text-white" : "border border-line"}`}>{s.done ? "✓" : i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-medium ${s.done ? "text-zinc-500" : ""}`}>{s.title}</span>
                  <span className="block text-xs text-zinc-500">{s.why}</span>
                </span>
                {s.optional && !s.done && <span className="shrink-0 text-[11px] text-zinc-500">optional</span>}
                {next?.id === s.id && <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">next</span>}
              </button>
              {s.warning && <p className="mx-3 mb-2 break-words text-xs text-red-500">{s.warning}</p>}
              {open && (
                <div className="border-t border-line px-3 py-3">
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {s.how.map((h) => <li key={h}>{h}</li>)}
                  </ul>
                  {s.tab === "integrations" && !canManage ? (
                    <p className="mt-3 text-xs text-zinc-500">Only the owner or an admin can do this step.</p>
                  ) : (
                    <button type="button" onClick={() => onGo(s.tab, s.pack)} className="mt-3 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white">{s.button}</button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-4 rounded-lg border border-line p-3 text-sm"><b>After setup:</b> {guide.after}</p>
    </section>
  );
}
