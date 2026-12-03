"use client";

import { useState } from "react";

export type AgentLite = { id: string; parentId: string | null; name: string; role: string; persona?: string };
export type AgentStatus = "idle" | "working" | "done";

const STYLE: Record<AgentStatus, string> = {
  idle: "border-zinc-300 dark:border-zinc-700",
  working: "border-amber-500 bg-amber-50 dark:bg-amber-950/40",
  done: "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40",
};
const DOT: Record<AgentStatus, string> = {
  idle: "bg-zinc-400",
  working: "bg-amber-500 animate-pulse",
  done: "bg-emerald-500",
};

type DragProps = {
  dragId: string | null;
  setDragId: (id: string | null) => void;
  over: string | null;
  setOver: (id: string | null) => void;
  onMove?: (agentId: string, newParentId: string) => void;
};

function Node({
  agent, agents, status, selected, onSelect, drag,
}: {
  agent: AgentLite;
  agents: AgentLite[];
  status?: Record<string, AgentStatus>;
  selected?: string | null;
  onSelect?: (id: string) => void;
  drag: DragProps;
}) {
  const kids = agents.filter((a) => a.parentId === agent.id);
  const s = status?.[agent.id] ?? "idle";
  const movable = !!drag.onMove && !!agent.parentId; // the CEO stays on top
  const target = !!drag.onMove && drag.dragId !== null && drag.dragId !== agent.id;
  return (
    <li className="flex flex-col items-center">
      <button
        draggable={movable}
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", agent.id);
          e.dataTransfer.effectAllowed = "move";
          drag.setDragId(agent.id);
        }}
        onDragEnd={() => { drag.setDragId(null); drag.setOver(null); }}
        onDragOver={(e) => { if (target) { e.preventDefault(); drag.setOver(agent.id); } }}
        onDragLeave={() => drag.over === agent.id && drag.setOver(null)}
        onDrop={(e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData("text/plain");
          drag.setOver(null);
          drag.setDragId(null);
          if (id && id !== agent.id) drag.onMove?.(id, agent.id);
        }}
        onClick={() => onSelect?.(agent.id)}
        className={`min-w-32 rounded-lg border px-3 py-2 text-center text-sm ${STYLE[s]} ${selected === agent.id ? "ring-2 ring-blue-500" : ""} ${movable ? "cursor-grab active:cursor-grabbing" : ""} ${drag.over === agent.id ? "bg-orange-50 ring-2 ring-[var(--accent)] dark:bg-orange-950/30" : ""} ${drag.dragId === agent.id ? "opacity-40" : ""}`}
      >
        <div className="flex items-center justify-center gap-1.5 font-medium">
          {status && <span className={`h-2 w-2 rounded-full ${DOT[s]}`} />}
          {agent.persona || agent.name}
        </div>
        <div className="text-xs text-zinc-500">{agent.persona ? agent.name : agent.role}</div>
        {status && <div className="mt-0.5 text-[10px] uppercase tracking-wide text-zinc-500">{s}</div>}
      </button>
      {kids.length > 0 && (
        <>
          <div className="h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
          <ul className="flex items-start gap-4 border-t border-zinc-300 pt-4 dark:border-zinc-700">
            {kids.map((k) => (
              <Node key={k.id} agent={k} agents={agents} status={status} selected={selected} onSelect={onSelect} drag={drag} />
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

/** Org chart. With onMove, nodes can be dragged and dropped onto another person to change who they report to. */
export default function OrgChart(props: {
  agents: AgentLite[];
  status?: Record<string, AgentStatus>;
  selected?: string | null;
  onSelect?: (id: string) => void;
  onMove?: (agentId: string, newParentId: string) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const roots = props.agents.filter((a) => !a.parentId);
  const drag: DragProps = { dragId, setDragId, over, setOver, onMove: props.onMove };
  return (
    <div className="overflow-x-auto pb-2">
      {props.onMove && <p className="mb-2 text-xs text-zinc-500">Tip: drag a person and drop them onto another person to make them report to that person.</p>}
      <ul className="flex min-w-max justify-center gap-6">
        {roots.map((r) => (
          <Node key={r.id} agent={r} agents={props.agents} status={props.status} selected={props.selected} onSelect={props.onSelect} drag={drag} />
        ))}
      </ul>
    </div>
  );
}
