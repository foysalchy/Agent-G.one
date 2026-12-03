"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import ModelPicker, { type AiInfo } from "./ModelPicker";
import { STATUS, type Team } from "./useTeamStatus";

export type WsAgent = { id: string; parentId: string | null; name: string; role: string; persona: string; systemPrompt: string; model: string };
type Msg = { id: string; authorType: string; authorName: string; agentId: string | null; content: string; createdAt: string };
type Tab = "chat" | "activity" | "files" | "settings";

const field = "w-full rounded-lg border border-line px-3 py-2 text-sm";
const time = (s: string) => new Date(s).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function AgentPanel({
  projectId, agent, agents, team, ai, canEdit, onClose, onSelect, onTask, onAdd, onChanged, onOpenEditor,
}: {
  projectId: string;
  agent: WsAgent;
  agents: WsAgent[];
  team: Team;
  ai: AiInfo | null;
  canEdit: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onTask: (agentId: string, goal: string) => Promise<boolean>;
  onAdd: (parentId?: string) => void;
  onChanged: () => void;
  onOpenEditor: () => void;
}) {
  const [tab, setTab] = useState<Tab>("chat");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [prompt, setPrompt] = useState(agent.systemPrompt);
  const end = useRef<HTMLDivElement>(null);
  const who = agent.persona || agent.name;
  const st = team.status[agent.id] ?? "idle";
  const mine = team.items.filter((i) => i.agentId === agent.id);
  const files = [...new Set(mine.filter((i) => i.kind === "CODE").map((i) => i.text.replace(/^wrote /, "")))];
  const reports = agents.filter((a) => a.parentId === agent.id);
  const boss = agents.find((a) => a.id === agent.parentId);

  const loadChat = useCallback(() => {
    const tag = `@${agent.name.toLowerCase()}`;
    api<Msg[]>(`/api/projects/${projectId}/chat`)
      .then((all) => setMsgs(all.filter((m) => m.agentId === agent.id || (m.authorType === "CHAIRMAN" && m.content.toLowerCase().includes(tag))).slice(-30)))
      .catch(() => {});
  }, [projectId, agent.id, agent.name]);
  useEffect(() => loadChat(), [loadChat]);
  // braces matter: newer browsers return a promise from scrollIntoView, which an effect must not return
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [msgs.length]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  async function ask() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setNote("");
    try {
      await api(`/api/projects/${projectId}/chat`, "POST", { content: `@${agent.name} ${text.trim()}` });
      setText("");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not send");
    }
    loadChat();
    setBusy(false);
  }

  async function task() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setNote("");
    if (await onTask(agent.id, text.trim())) {
      setText("");
      setTab("activity");
    }
    setBusy(false);
  }

  async function save(body: Record<string, string>) {
    setNote("");
    try {
      await api(`/api/agents/${agent.id}`, "PATCH", body);
      setNote("Saved");
      onChanged();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <aside aria-label={`${who} details`} className="fixed inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l border-line bg-sidebar shadow-2xl xl:sticky xl:top-[53px] xl:z-0 xl:h-[calc(100vh-53px)] xl:w-96 xl:shrink-0 xl:shadow-none">
      <div className="flex items-start gap-3 p-4 pb-3">
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-lg font-semibold text-white" aria-hidden>{who.slice(0, 1).toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base">{agent.name}</h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS[st].chip}`}>{STATUS[st].label}</span>
          </div>
          <p className="truncate text-xs text-zinc-500">{agent.persona ? `${agent.persona} · ` : ""}{agent.role}</p>
        </div>
        <button onClick={onClose} aria-label="Close panel" className="rounded-md px-2 py-1 text-zinc-500 hover:text-foreground">✕</button>
      </div>

      <div role="tablist" className="flex gap-1 border-b border-line px-3">
        {(["chat", "activity", "files", "settings"] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm capitalize ${tab === t ? "border-accent font-semibold" : "border-transparent text-zinc-500 hover:text-foreground"}`}>{t}</button>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === "chat" && (
          <>
            {msgs.length === 0 && <p className="text-sm text-zinc-500">No messages with {who} yet. Ask a question, or hand over a task.</p>}
            <ul className="space-y-2">
              {msgs.map((m) => (
                <li key={m.id} className={`rounded-xl border border-line p-3 text-sm ${m.authorType === "CHAIRMAN" ? "ml-8 bg-accent-soft" : "mr-4 bg-surface"}`}>
                  <div className="mb-1 flex justify-between gap-2 text-[11px] text-zinc-500"><span>{m.authorType === "CHAIRMAN" ? "You" : who}</span><span>{time(m.createdAt)}</span></div>
                  <div className="whitespace-pre-wrap break-words">{m.content}</div>
                </li>
              ))}
            </ul>
            <div ref={end} />
          </>
        )}

        {tab === "activity" &&
          (mine.length === 0 ? (
            <p className="text-sm text-zinc-500">{who} has not done anything yet.</p>
          ) : (
            <ul className="space-y-2">
              {mine.slice(0, 40).map((i) => (
                <li key={i.id} className="rounded-lg border border-line bg-surface p-2.5 text-xs">
                  <div className="break-words">{i.text}</div>
                  <div className="mt-1 flex justify-between text-[11px] text-zinc-500"><span>{time(i.at)}</span>{i.runId && <Link href={`/runs/${i.runId}`} className="text-accent">Open task →</Link>}</div>
                </li>
              ))}
            </ul>
          ))}

        {tab === "files" && (
          <>
            {files.length === 0 ? <p className="text-sm text-zinc-500">No files written recently.</p> : (
              <ul className="space-y-1">{files.map((f) => <li key={f} className="break-all rounded-lg border border-line bg-surface px-2.5 py-2 font-mono text-xs">{f}</li>)}</ul>
            )}
            <button onClick={onOpenEditor} className="text-sm font-medium text-accent">Open code editor →</button>
          </>
        )}

        {tab === "settings" && (
          <div className="space-y-4">
            <label className="block text-xs font-medium">Personal name
              <input defaultValue={agent.persona} disabled={!canEdit} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== agent.persona && save({ persona: e.target.value.trim() })} className={`${field} mt-1`} />
            </label>
            {ai && (
              <div className="text-xs font-medium">AI model
                <div className="mt-1"><ModelPicker ai={ai} disabled={!canEdit} value={agent.model || ai.defaultModel} onChange={(model) => save({ model })} /></div>
              </div>
            )}
            <label className="block text-xs font-medium">Instructions
              <textarea value={prompt} disabled={!canEdit} onChange={(e) => setPrompt(e.target.value)} rows={9} className={`${field} mt-1 font-normal`} />
            </label>
            {canEdit && <button disabled={!prompt.trim() || prompt === agent.systemPrompt} onClick={() => save({ systemPrompt: prompt })} className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40">Save instructions</button>}
          </div>
        )}

        {note && <p className="text-sm text-zinc-500" role="status">{note}</p>}

        {tab !== "settings" && (
          <div className="border-t border-line pt-3">
            <h4 className="mb-2 text-sm font-semibold">Team</h4>
            {boss && <button onClick={() => onSelect(boss.id)} className="mb-2 block text-xs text-zinc-500 hover:text-accent">Reports to {boss.persona || boss.name} ({boss.name})</button>}
            <ul className="space-y-1">
              {reports.map((r) => (
                <li key={r.id}>
                  <button onClick={() => onSelect(r.id)} className="flex w-full items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-left text-sm">
                    <span className={`h-2 w-2 rounded-full ${STATUS[team.status[r.id] ?? "idle"].dot}`} />
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <span className="text-[11px] text-zinc-500">{STATUS[team.status[r.id] ?? "idle"].label}</span>
                  </button>
                </li>
              ))}
            </ul>
            {canEdit && <button onClick={() => onAdd(agent.id)} className="mt-2 w-full rounded-lg border border-dashed border-line py-2 text-sm text-zinc-500 hover:text-foreground">+ Add someone under {who}</button>}
          </div>
        )}
      </div>

      {tab === "chat" && canEdit && (
        <div className="border-t border-line p-3">
          <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(); } }} rows={2} placeholder={`Message ${who}…`} aria-label={`Message ${who}`} className={`${field} resize-none`} />
          <div className="mt-2 flex justify-end gap-2">
            <button onClick={task} disabled={busy || !text.trim()} className="rounded-lg border border-line px-3 py-1.5 text-sm disabled:opacity-40">Give as task</button>
            <button onClick={ask} disabled={busy || !text.trim()} className="rounded-md bg-zinc-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">{busy ? "Sending…" : "Send"}</button>
          </div>
        </div>
      )}
    </aside>
  );
}
