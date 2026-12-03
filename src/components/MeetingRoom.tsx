"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { useVoice } from "@/hooks/useVoice";
import Avatar from "./Avatar";
import AttachBar from "./AttachBar";
import { withBase } from "@/lib/basePath";

type Msg = { id: string; authorType: string; authorName: string; agentId: string | null; content: string; attachments: string; createdAt: string };
type Meeting = { id: string; projectId: string; runId: string | null; topic: string; convener: string; status: string; decision: string | null; live: boolean };
type Person = { id: string; name: string; persona: string; role: string };
type Data = { meeting: Meeting; messages: Msg[]; people: Person[]; busy: boolean };

const IMG = /\.(png|jpe?g|gif|webp)$/i;
const atts = (s: string): string[] => {
  try {
    return JSON.parse(s || "[]");
  } catch {
    return [];
  }
};

export default function MeetingRoom({ meetingId, canEdit }: { meetingId: string; canEdit: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [text, setText] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [lang, setLang] = useState("en-US");
  const [zoom, setZoom] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const spoken = useRef<string | null>(null);
  const textRef = useRef("");
  const itemsRef = useRef<string[]>([]);

  const load = useCallback(() => {
    api<Data>(`/api/meetings/${meetingId}`).then(setData).catch((e) => setError(e.message));
  }, [meetingId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 1800);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [data?.messages.length, data?.busy]);

  useEffect(() => {
    textRef.current = text;
    itemsRef.current = items;
  }, [text, items]);

  async function send(content: string, attachments: string[]) {
    if (!content.trim() && !attachments.length) return;
    setError("");
    try {
      const r = await api<{ note: string }>(`/api/meetings/${meetingId}`, "POST", { content, attachments });
      if (r.note) setError(r.note);
      setText("");
      setItems([]);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  const voice = useVoice(lang, (heard) => send(heard, itemsRef.current));

  // read new agent messages aloud while voice mode is on
  useEffect(() => {
    if (!voice.on || !data) return;
    const last = data.messages.at(-1);
    if (!last || last.id === spoken.current) return;
    if (spoken.current === null) {
      spoken.current = last.id;
      return;
    }
    const fresh = data.messages.slice(data.messages.findIndex((m) => m.id === spoken.current) + 1).filter((m) => m.authorType === "AGENT");
    spoken.current = last.id;
    void (async () => {
      for (const m of fresh) await voice.say(`${m.authorName}. ${m.content.replace(/^🖥[^\n]*\n?/, "Sharing my screen. ")}`);
    })();
  }, [data, voice]);

  async function discuss() {
    setError("");
    try {
      const r = await api<{ started: boolean }>(`/api/meetings/${meetingId}/discuss`, "POST", { rounds: 1 });
      if (!r.started) setError("They are already talking.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  async function finish() {
    if (!confirm("End the meeting? The first person in the room will write the decision and action items.")) return;
    setError("");
    try {
      await api(`/api/meetings/${meetingId}/end`, "POST");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  const m = data?.meeting;
  const open = m?.status === "OPEN";
  const who = (id: string | null) => data?.people.find((p) => p.id === id);
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      {m && <Link href={`/projects/${m.projectId}#meetings`} className="text-sm text-zinc-500 underline">← Project</Link>}
      {error && <p className="mt-3 rounded-md bg-amber-50 p-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">{error}</p>}
      {!data || !m ? (
        <p className="mt-4 text-sm text-zinc-500">Loading…</p>
      ) : (
        <>
          <h1 className="mt-2 text-lg font-semibold">{m.topic}</h1>
          <p className="text-sm text-zinc-500">
            {m.live ? `Started by ${m.convener}` : `Called by ${m.convener}`} · {open ? <span className="text-amber-600">in progress{m.live ? "" : " — you can join below"}</span> : "ended"}
          </p>
          {m.live && (
            <div className="mt-3 flex flex-wrap gap-2">
              {data.people.map((p) => (
                <span key={p.id} className="flex items-center gap-1.5 rounded-full border border-zinc-200 py-0.5 pl-0.5 pr-3 text-xs dark:border-zinc-700">
                  <Avatar name={p.persona || p.name} size={22} />
                  {p.persona || p.name} <span className="text-zinc-400">· {p.name}</span>
                </span>
              ))}
            </div>
          )}

          <div className="mt-4 space-y-3">
            {data.messages.map((x) => {
              const p = who(x.agentId);
              const files = atts(x.attachments);
              const me = x.authorType === "CHAIRMAN";
              const sys = x.authorType === "SYSTEM";
              return (
                <div key={x.id} className={`flex gap-2 ${me ? "flex-row-reverse" : ""}`}>
                  {!sys && <Avatar name={x.authorName} size={30} />}
                  <div className={`max-w-[85%] rounded-lg border p-3 text-sm ${me ? "border-blue-400 bg-blue-50 dark:bg-blue-950/30" : sys ? "mx-auto max-w-full border-dashed border-zinc-300 text-zinc-500 dark:border-zinc-700" : "border-zinc-200 dark:border-zinc-800"}`}>
                    {!sys && <div className="mb-0.5 text-xs font-medium">{x.authorName}{p ? <span className="font-normal text-zinc-500"> · {p.name}</span> : null}{me && " (you)"}</div>}
                    <div className="whitespace-pre-wrap break-words">{x.content}</div>
                    {files.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {files.map((f) =>
                          IMG.test(f) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={f} src={withBase(`/api/projects/${m.projectId}/asset?path=${encodeURIComponent(f)}`)} alt="Shared screen" onClick={() => setZoom(f)} className="max-h-48 cursor-zoom-in rounded-md border border-zinc-300 dark:border-zinc-700" />
                          ) : (
                            <a key={f} href={withBase(`/api/projects/${m.projectId}/asset?path=${encodeURIComponent(f)}`)} target="_blank" className="rounded border border-zinc-300 px-2 py-1 text-xs underline">{f.split("/").pop()}</a>
                          ),
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {data.busy && <p className="pl-10 text-xs text-zinc-500">The team is talking…</p>}
            <div ref={end} />
          </div>

          {m.decision && (
            <div className="mt-4 rounded-lg border border-emerald-500 p-4">
              <h2 className="mb-1 font-medium">Decision &amp; action items</h2>
              <div className="whitespace-pre-wrap text-sm">{m.decision}</div>
            </div>
          )}

          {open && canEdit && (
            <div className="mt-4 space-y-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(text, items);
                  }
                }}
                rows={2}
                placeholder={m.live ? "Say something to the team… (tag @Name to ask one person; Enter to send)" : "Join the discussion — agents read this before their next turn"}
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              />
              <AttachBar projectId={m.projectId} items={items} onChange={setItems} />
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => send(text, items)} className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white dark:bg-white dark:text-zinc-900">Send</button>
                <button onClick={voice.toggle} className={`rounded-md border px-3 py-2 text-sm font-medium ${voice.on ? "border-red-500 bg-red-50 text-red-700" : "border-zinc-300"}`}>
                  {voice.on ? (voice.listening ? "🎙 Listening… (tap to stop)" : data.busy ? "💬 Team talking…" : "🎙 Voice on (tap to stop)") : "🎙 Voice"}
                </button>
                <select value={lang} onChange={(e) => setLang(e.target.value)} disabled={voice.on} className="rounded-md border border-zinc-300 bg-transparent px-2 py-2 text-sm">
                  <option value="en-US">English</option>
                  <option value="bn-BD">বাংলা</option>
                  <option value="hi-IN">हिन्दी</option>
                </select>
                {m.live && <button onClick={discuss} disabled={data.busy} className="rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:opacity-50">💬 Let them discuss</button>}
                <button onClick={finish} disabled={data.busy} className="ml-auto rounded-md border border-red-400 px-3 py-2 text-sm text-red-600 disabled:opacity-50">End meeting</button>
              </div>
              {voice.error && <p className="text-xs text-red-600">{voice.error}</p>}
            </div>
          )}
        </>
      )}
      {zoom && m && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70 p-4" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={withBase(`/api/projects/${m.projectId}/asset?path=${encodeURIComponent(zoom)}`)} alt="Shared screen" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </main>
  );
}
