"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";

type Msg = { role: "user" | "assistant"; content: string };

const IDEAS = ["Ekhon amake ki ki setup korte hobe?", "Email keno jacche na?", "Khoroch kivabe komabo?", "What is my team doing now?"];
const TAB_NAME: Record<string, string> = { setup: "Setup guide", agents: "Agents", activity: "Home", report: "Weekly report", tasks: "My tasks", chat: "Chat", meetings: "Meetings", team: "Team setup", creative: "Creative studio", files: "Files", code: "Code editor", sales: "Sales & leads", ads: "Facebook Ads", company: "Company profile", ai: "AI models", integrations: "Connections", access: "Website access", automation: "Automation", audit: "History" };

/** Floating "Ask the guide" chat: setup help from inside the app. */
export default function GuideChat({ projectId, onGo }: { projectId: string; onGo: (tab: string) => void }) {
  const key = `guide-${projectId}`;
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMsgs(JSON.parse(localStorage.getItem(key) ?? "[]"));
    } catch {
      /* private window: no history */
    }
  }, [key]);
  useEffect(() => {
    // braces matter: newer browsers return a promise from scrollIntoView
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy, open]);

  const keep = (next: Msg[]) => {
    setMsgs(next);
    try {
      localStorage.setItem(key, JSON.stringify(next.slice(-30)));
    } catch {
      /* ignore */
    }
  };

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q.slice(0, 4000) }];
    keep(next);
    setText("");
    setError("");
    setBusy(true);
    try {
      const r = await api<{ text: string }>(`/api/projects/${projectId}/guide`, "POST", { messages: next.slice(-11).map((m) => ({ ...m, content: m.content.slice(0, 4000) })) });
      keep([...next, { role: "assistant", content: r.text }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not answer");
      keep(msgs);
      setText(q);
    }
    setBusy(false);
  }

  // [[tab:ai]] in an answer becomes a button that opens that screen
  const render = (content: string) => {
    const tabs = [...new Set([...content.matchAll(/\[\[tab:(\w+)\]\]/g)].map((m) => m[1]))].filter((t) => TAB_NAME[t]);
    return (
      <>
        <p className="whitespace-pre-wrap">{content.replace(/\s*\[\[tab:\w+\]\]/g, "").replace(/\*\*/g, "")}</p>
        {!!tabs.length && (
          <span className="mt-2 flex flex-wrap gap-1.5">
            {tabs.map((t) => (
              <button key={t} type="button" onClick={() => { onGo(t); setOpen(false); }} className="rounded-full border border-line px-2.5 py-1 text-xs font-medium text-accent">Open {TAB_NAME[t]} →</button>
            ))}
          </span>
        )}
      </>
    );
  };

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="fixed bottom-4 right-4 z-40 rounded-full bg-accent px-4 py-3 text-sm font-semibold text-white shadow-lg">
        Ask the guide
      </button>
    );

  return (
    <div role="dialog" aria-label="Guide chat" onKeyDown={(e) => e.key === "Escape" && setOpen(false)} className="fixed bottom-4 right-4 z-40 flex h-[min(560px,calc(100vh-6rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Guide</p>
          <p className="text-[11px] text-zinc-500">Setup help. It explains; it does not change anything.</p>
        </div>
        {!!msgs.length && <button type="button" onClick={() => keep([])} className="text-xs text-zinc-500 hover:text-accent">Clear</button>}
        <button type="button" onClick={() => setOpen(false)} aria-label="Close guide" className="rounded-md px-2 py-1 text-sm">✕</button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {!msgs.length && (
          <div className="space-y-2">
            <p className="text-zinc-500">Ask anything about setting up this project. বাংলাতেও লিখতে পারেন।</p>
            {IDEAS.map((i) => <button key={i} type="button" onClick={() => ask(i)} className="block w-full rounded-lg border border-line px-3 py-2 text-left text-xs hover:border-accent">{i}</button>)}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "ml-8 rounded-xl bg-accent-soft px-3 py-2" : "mr-4 rounded-xl border border-line px-3 py-2"}>
            {m.role === "user" ? <p className="whitespace-pre-wrap">{m.content}</p> : render(m.content)}
          </div>
        ))}
        {busy && <p role="status" className="text-xs text-zinc-500">Thinking…</p>}
        {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void ask(text); }} className="flex gap-2 border-t border-line p-3">
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="Ask a question…" aria-label="Your question" className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 text-sm" />
        <button disabled={busy || !text.trim()} className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">Send</button>
      </form>
    </div>
  );
}
