"use client";

import Link from "next/link";
import { useState } from "react";
import Avatar from "./Avatar";
import Icon from "./Icon";
import ActivityTimeline, { type Person } from "./ActivityTimeline";
import { PendingApprovals } from "./ProjectSettings";
import type { AiInfo } from "./ModelPicker";

export type RunRow = { id: string; goal: string; status: string; createdAt: string };

const STATUS: Record<string, [string, string]> = {
  RUNNING: ["Working", "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"],
  COMPLETED: ["Done", "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"],
  FAILED: ["Failed", "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"],
  CANCELLED: ["Cancelled", "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"],
};

export function RunList({ runs }: { runs: RunRow[] }) {
  return (
    <ul className="divide-y divide-line">
      {runs.map((r) => {
        const [label, cls] = STATUS[r.status] ?? [r.status.toLowerCase(), "bg-zinc-200 text-zinc-700"];
        return (
          <li key={r.id}>
            <Link href={`/runs/${r.id}`} className="flex items-center gap-3 rounded-lg px-1 py-2.5 hover:bg-zinc-100 dark:hover:bg-zinc-800">
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{r.goal}</span>
              <span className="hidden shrink-0 text-xs text-zinc-500 sm:inline">{new Date(r.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
              <Icon name="arrow" className="h-3.5 w-3.5 text-zinc-400" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ideas(people: Person[]) {
  const has = (re: RegExp) => people.some((p) => re.test(`${p.name} ${p.role}`));
  const out: [string, string][] = [];
  if (has(/store|e-?commerce/i)) out.push(["Find winning products", "Research 3 product ideas for my store in the [niche] niche for customers in [country], with supplier cost and margin."]);
  if (has(/seo/i)) out.push(["Check my SEO", "Do an SEO audit of my website https://… and give me the 10 most important fixes."]);
  if (has(/developer|engineer|tech lead/i)) out.push(["Build a landing page", "Build a modern, mobile-friendly landing page for [business]. Sections: hero, services, pricing, FAQ, contact."]);
  if (has(/designer|creative/i)) out.push(["Design a post", "Create a social media post for [product] in our brand style. Headline: …"]);
  if (has(/sales|lead/i)) out.push(["Find clients", "Find 10 businesses in [city] that need a website, check their sites and save them as leads."]);
  if (has(/assistant/i)) out.push(["Sort my inbox", "Summarise my important emails from the last 3 days and draft replies for me to review."]);
  if (!out.length) out.push(["Make a plan", "Make a step-by-step plan for [goal] and tell me what you need from me."]);
  return out.slice(0, 4);
}

export default function ProjectHome({
  projectId, canEdit, canManage, people, runs, busy, ai, filter, onFilter, onStart, onGo,
}: {
  projectId: string;
  canEdit: boolean;
  canManage: boolean;
  people: Person[];
  runs: RunRow[];
  busy: boolean;
  ai: AiInfo | null;
  filter: string | null;
  onFilter: (id: string | null) => void;
  onStart: (goal: string) => void;
  onGo: (tab: "chat" | "ai" | "team" | "integrations" | "automation") => void;
}) {
  const [goal, setGoal] = useState("");
  const lead = people[0];
  const hasKey = ai ? Object.values(ai.providers).some((p) => p.configured) : true;
  const steps = [
    { done: hasKey, title: "Connect an AI key", text: "Your team needs it to think.", action: "Add key", tab: "ai" as const },
    { done: runs.length > 0, title: "Give the first task", text: "Write it in the box above.", action: "Or chat first", tab: "chat" as const },
    { done: false, title: "Connect your tools (optional)", text: "Email, GitHub, Shopify, Google and more.", action: "Connect", tab: "integrations" as const },
  ];
  const showSteps = !!ai && (!hasKey || runs.length === 0);
  const submit = () => {
    if (goal.trim() && !busy) onStart(goal.trim());
  };

  return (
    <div className="space-y-6">
      <PendingApprovals projectId={projectId} canManage={canManage} />

      {canEdit && (
        <section className="rounded-lg border border-line">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex -space-x-2">
              {people.slice(0, 5).map((p) => <Avatar key={p.id} name={p.persona || p.name} size={30} />)}
            </div>
            <div>
              <h2 className="text-lg leading-tight">What should your team do?</h2>
              <p className="text-sm text-zinc-500">{lead ? `${lead.persona || lead.name} will plan it and share the work.` : "Add people to your team first."}</p>
            </div>
          </div>
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
            }}
            rows={3}
            placeholder="Write it like you would tell a colleague… (বাংলাতেও লিখতে পারেন)"
            className="w-full resize-y rounded-xl border border-line px-4 py-3"
            aria-label="Task for the team"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {ideas(people).map(([label, text]) => (
              <button key={label} type="button" onClick={() => setGoal(text)} className="rounded-full border border-line px-3 py-1.5 text-xs hover:border-accent hover:bg-accent-soft">{label}</button>
            ))}
            <button type="button" onClick={submit} disabled={busy || !goal.trim() || !people.length} className="ml-auto inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {busy ? "Starting…" : <>Start work <Icon name="arrow" /></>}
            </button>
          </div>
        </section>
      )}

      {canManage && (
        <button onClick={() => onGo("automation")} className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-accent-soft px-4 py-3 text-left">
          <span>
            <span className="block text-sm font-semibold">Want the team to work 24/7?</span>
            <span className="block text-xs text-zinc-600 dark:text-zinc-400">Ready-made autopilot: client hunting, broken website finding, proposals, replies, store and SEO routines.</span>
          </span>
          <span className="shrink-0 text-sm font-medium text-accent">Open autopilot →</span>
        </button>
      )}

      {showSteps && (
        <section className="rounded-lg border border-line">
          <h2 className="mb-3 text-base">Getting started</h2>
          <ol className="grid gap-3 md:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.title} className={`rounded-xl border border-line p-3 ${s.done ? "opacity-60" : ""}`}>
                <div className="flex items-center gap-2">
                  <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${s.done ? "bg-emerald-600 text-white" : "bg-accent-soft text-accent"}`}>{s.done ? <Icon name="check" className="h-3.5 w-3.5" /> : i + 1}</span>
                  <span className="text-sm font-semibold">{s.title}</span>
                </div>
                <p className="mt-1.5 text-xs text-zinc-500">{s.text}</p>
                {!s.done && (s.tab !== "integrations" || canManage) && <button onClick={() => onGo(s.tab)} className="mt-2 text-xs font-medium text-accent hover:underline">{s.action} →</button>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {runs.length > 0 && (
        <section className="rounded-lg border border-line">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-base">Latest tasks</h2>
            <button onClick={() => onGo("chat")} className="text-xs font-medium text-accent hover:underline">See all →</button>
          </div>
          <RunList runs={runs.slice(0, 4)} />
        </section>
      )}

      <ActivityTimeline projectId={projectId} people={people} filter={filter} onFilter={onFilter} />
    </div>
  );
}
