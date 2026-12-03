"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import Icon from "./Icon";
import AgentPanel, { type WsAgent } from "./AgentPanel";
import { STATUS, type Team } from "./useTeamStatus";

const HUES = ["#3b82f6", "#10b981", "#8b5cf6", "#f43f5e", "#f59e0b", "#06b6d4", "#ec4899", "#84cc16"];
const LEAD = "#6366f1";

export const fmtTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

type Shared = {
  agents: WsAgent[];
  team: Team;
  canEdit: boolean;
  selected: string | null;
  closed: Set<string>;
  toggle: (id: string) => void;
  select: (id: string) => void;
  send: (agentId: string, goal: string) => Promise<boolean>;
  onMove?: (agentId: string, parentId: string) => void;
};

function Card({ agent, depth, hue, s }: { agent: WsAgent; depth: number; hue: string; s: Shared }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [over, setOver] = useState(false);
  const kids = s.agents.filter((a) => a.parentId === agent.id).length;
  const st = s.team.status[agent.id] ?? "idle";
  const task = s.team.working.find((w) => w.agentId === agent.id)?.task;
  const used = s.team.usage[agent.id];
  const open = !s.closed.has(agent.id);
  const small = depth >= 2;
  const who = agent.persona || agent.name;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    if (await s.send(agent.id, text.trim())) setText("");
    setSending(false);
  }

  return (
    <article
      onClick={() => s.select(agent.id)}
      onDragOver={(e) => { if (s.onMove) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData("text/agent");
        if (id && id !== agent.id) s.onMove?.(id, agent.id);
      }}
      className={`cursor-pointer rounded-xl border bg-surface text-left ${small ? "w-56 p-2.5" : depth === 0 ? "w-80 p-3.5" : "w-60 p-3"} ${over ? "ring-2 ring-accent" : ""}`}
      style={{
        borderColor: `color-mix(in srgb, ${hue} ${s.selected === agent.id ? 100 : 45}%, var(--border))`,
        boxShadow: s.selected === agent.id ? `0 0 0 3px color-mix(in srgb, ${hue} 22%, transparent)` : undefined,
      }}
    >
      <div
        className="flex items-start gap-2.5"
        draggable={!!s.onMove && !!agent.parentId}
        onDragStart={(e) => { e.dataTransfer.setData("text/agent", agent.id); e.dataTransfer.effectAllowed = "move"; }}
      >
        <span className={`inline-flex shrink-0 items-center justify-center rounded-lg font-semibold text-white ${small ? "h-8 w-8 text-sm" : "h-10 w-10"}`} style={{ background: hue }} aria-hidden>
          {who.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={(e) => { e.stopPropagation(); s.select(agent.id); }} className="block w-full truncate text-left text-sm font-semibold" title={`${agent.name} · open details`}>{agent.name}</button>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
            <span className="truncate text-zinc-500">{agent.persona}</span>
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px font-medium ${STATUS[st].chip}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${STATUS[st].dot} ${st === "running" ? "animate-pulse" : ""}`} />
              {STATUS[st].label}
            </span>
          </div>
        </div>
        {kids > 0 && (
          <button type="button" onClick={(e) => { e.stopPropagation(); s.toggle(agent.id); }} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} ${who}'s team`} className="rounded-md px-1.5 text-xs text-zinc-500 hover:text-foreground">
            {open ? "▴" : `▾ ${kids}`}
          </button>
        )}
      </div>

      <p className={`mt-2 line-clamp-2 text-xs ${task ? "text-foreground" : "text-zinc-500"}`}>{task ?? agent.role}</p>

      {!small && (
        <div className="mt-2 flex flex-wrap gap-x-3 text-[11px] text-zinc-500">
          {kids > 0 && <span>{kids} report{kids > 1 ? "s" : ""}</span>}
          <span>{used ? `${fmtTokens(used.tokens)} tokens` : "not used yet"}</span>
          {used && used.costUsd > 0 && <span>~${used.costUsd.toFixed(2)}</span>}
        </div>
      )}

      {s.canEdit && (
        <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="mt-2.5 flex gap-1">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={small ? "Give a task…" : `Give ${who} a task…`} aria-label={`Task for ${who}`} className="min-w-0 flex-1 rounded-md border border-line px-2.5 py-1.5 text-xs" />
          <button disabled={sending || !text.trim()} aria-label={`Send task to ${who}`} className="inline-flex w-8 items-center justify-center rounded-md text-white disabled:opacity-40" style={{ background: hue }}>
            <Icon name="arrow" className="h-3.5 w-3.5" />
          </button>
        </form>
      )}
    </article>
  );
}

/** Department members and below, stacked vertically so wide teams stay readable. */
function Stack({ parent, depth, hue, s }: { parent: string; depth: number; hue: string; s: Shared }) {
  const kids = s.agents.filter((a) => a.parentId === parent);
  if (!kids.length || s.closed.has(parent)) return null;
  return (
    <ul className="tree-list self-start" style={{ "--branch": `color-mix(in srgb, ${hue} 55%, var(--border))` } as React.CSSProperties}>
      {kids.map((k) => (
        <li key={k.id}>
          <Card agent={k} depth={depth} hue={hue} s={s} />
          <Stack parent={k.id} depth={depth + 1} hue={hue} s={s} />
        </li>
      ))}
    </ul>
  );
}

function Tree({ root, s }: { root: WsAgent; s: Shared }) {
  const heads = s.agents.filter((a) => a.parentId === root.id);
  // many direct reports without a team of their own share a column, two high, so the tree stays narrow
  const hasTeam = (a: WsAgent) => s.agents.some((x) => x.parentId === a.id);
  const loners = heads.filter((h) => !hasTeam(h));
  const columns: WsAgent[][] = heads.length > 4 ? [...heads.filter(hasTeam).map((h) => [h]), ...loners.flatMap((h, i) => (i % 2 ? [] : [loners.slice(i, i + 2)]))] : heads.map((h) => [h]);
  const hueOf = (a: WsAgent) => HUES[heads.indexOf(a) % HUES.length];
  return (
    <div className="flex flex-col items-center">
      <Card agent={root} depth={0} hue={LEAD} s={s} />
      {heads.length > 0 && !s.closed.has(root.id) && (
        <ul className="tree-row" style={{ "--stem": LEAD } as React.CSSProperties}>
          {columns.map((col) => (
            <li key={col[0].id} style={{ "--branch": `color-mix(in srgb, ${hueOf(col[0])} 70%, var(--border))` } as React.CSSProperties}>
              {col.map((h, i) => (
                <div key={h.id} className="flex flex-col items-center">
                  {i > 0 && <span aria-hidden className="h-4 border-l-2" style={{ borderColor: "var(--branch)" }} />}
                  <Card agent={h} depth={1} hue={hueOf(h)} s={s} />
                  <Stack parent={h.id} depth={2} hue={hueOf(h)} s={s} />
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AgentWorkspace({
  projectId, name, agents, loading, team, canEdit, ai, onChanged, onMove, onAdd, onOpenEditor,
}: {
  loading: boolean;
  projectId: string;
  name: string;
  agents: WsAgent[];
  team: Team;
  canEdit: boolean;
  ai: React.ComponentProps<typeof AgentPanel>["ai"];
  onChanged: () => void;
  onMove?: (agentId: string, parentId: string) => void;
  onAdd: (parentId?: string) => void;
  onOpenEditor: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState<number | null>(null); // null = fit to the window
  const [fit, setFit] = useState(1);
  const [sent, setSent] = useState<{ id: string; who: string } | null>(null);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const scale = zoom ?? fit;

  // shrink wide teams to fit, but never below a readable size
  useLayoutEffect(() => {
    const measure = () => {
      if (!box.current || !tree.current) return;
      const natural = tree.current.getBoundingClientRect().width / (Number(tree.current.style.zoom) || 1);
      if (natural) setFit(Math.max(0.7, Math.min(1, (box.current.clientWidth - 32) / natural)));
    };
    measure();
    const o = new ResizeObserver(measure);
    if (box.current) o.observe(box.current);
    return () => o.disconnect();
  }, [agents, closed, selected]);

  // start with the CEO in the middle of the canvas
  const count = agents.length;
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [count, fit]);

  async function send(agentId: string, goal: string) {
    setError("");
    setSent(null);
    try {
      const run = await api<{ id: string }>(`/api/projects/${projectId}/runs`, "POST", { goal, agentId });
      const a = agents.find((x) => x.id === agentId);
      setSent({ id: run.id, who: a?.persona || a?.name || "Agent" });
      team.reload();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start");
      return false;
    }
  }

  const runIds = [...new Set(team.working.map((w) => w.runId))];
  async function stopAll() {
    if (!confirm(`Stop ${runIds.length} running task${runIds.length > 1 ? "s" : ""}?`)) return;
    await Promise.all(runIds.map((id) => api(`/api/runs/${id}/cancel`, "POST").catch((e) => setError(e.message))));
    team.reload();
  }

  const parents = agents.filter((a) => a.parentId && agents.some((x) => x.parentId === a.id)).map((a) => a.id);
  const s: Shared = {
    agents, team, canEdit, selected, closed,
    toggle: (id) => setClosed((c) => { const n = new Set(c); if (!n.delete(id)) n.add(id); return n; }),
    select: setSelected,
    send,
    onMove,
  };
  const chosen = agents.find((a) => a.id === selected);
  const tool = "rounded-lg border border-line px-3 py-1.5 text-sm text-zinc-500 hover:text-foreground";

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3">
          <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-lg">{name}</h2>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${team.counts.running ? STATUS.running.chip : STATUS.idle.chip}`}>{team.counts.running ? "Active" : "Quiet"}</span>
            </div>
            <p className="text-xs text-zinc-500">{agents.length} agents · {team.counts.running} running · {team.counts.waiting} waiting · {team.counts.done} done today</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <button onClick={() => onAdd()} className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white"><Icon name="plus" /> Add agent</button>}
            {canEdit && runIds.length > 0 && <button onClick={stopAll} className="rounded-lg border border-rose-500/50 px-3 py-1.5 text-sm text-rose-500">Stop all</button>}
            {parents.length > 0 && <button onClick={() => setClosed(closed.size ? new Set() : new Set(parents))} className={tool}>{closed.size ? "Expand all" : "Collapse all"}</button>}
            <div className="flex items-center overflow-hidden rounded-lg border border-line text-sm">
              <button onClick={() => setZoom(Math.max(0.4, +(scale - 0.1).toFixed(2)))} aria-label="Zoom out" className="px-2.5 py-1.5 text-zinc-500 hover:text-foreground">−</button>
              <button onClick={() => setZoom(null)} title="Fit to window" className="w-14 border-x border-line py-1.5 text-xs text-zinc-500 hover:text-foreground">{Math.round(scale * 100)}%</button>
              <button onClick={() => setZoom(Math.min(1.5, +(scale + 0.1).toFixed(2)))} aria-label="Zoom in" className="px-2.5 py-1.5 text-zinc-500 hover:text-foreground">+</button>
            </div>
          </div>
        </div>

        {sent && (
          <div className="flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-4 py-2 text-sm">
            <span>{sent.who} started working.</span>
            <span className="flex gap-3"><Link href={`/runs/${sent.id}`} className="font-medium text-accent">Watch live →</Link><button onClick={() => setSent(null)} aria-label="Dismiss" className="text-zinc-500">✕</button></span>
          </div>
        )}
        {error && <p className="border-b border-line bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}

        <div ref={box} className="dot-grid min-h-[60vh] flex-1 overflow-auto p-4">
          {agents.length === 0 ? (
            <p className="text-sm text-zinc-500">{loading ? "Loading your team…" : "No agents yet."}</p>
          ) : (
            <div ref={tree} className="mx-auto w-max" style={{ zoom: scale }}>
              {agents.filter((a) => !a.parentId).map((r) => <Tree key={r.id} root={r} s={s} />)}
            </div>
          )}
        </div>
        <p className="border-t border-line px-4 py-2 text-xs text-zinc-500">Click a card for chat, activity, files and settings.{onMove ? " Drag a card by its name onto another to change who they report to." : ""}</p>
      </div>

      {chosen && (
        <AgentPanel key={chosen.id} projectId={projectId} agent={chosen} agents={agents} team={team} ai={ai} canEdit={canEdit} onClose={() => setSelected(null)} onSelect={setSelected} onTask={send} onAdd={onAdd} onChanged={onChanged} onOpenEditor={onOpenEditor} />
      )}
    </div>
  );
}
