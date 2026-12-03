"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import AttachBar from "./AttachBar";
import { withBase } from "@/lib/basePath";

type Recognition = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null; start(): void; stop(): void };

function speak(text: string, lang: string) {
  return new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(text.replace(/[*_`#>-]+/g, " ").slice(0, 600));
    u.lang = lang;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

type Msg = { id: string; authorType: string; authorName: string; content: string; attachments?: string; createdAt: string };

const parseAtt = (s?: string): string[] => {
  try {
    return JSON.parse(s || "[]");
  } catch {
    return [];
  }
};

export default function TeamChat({ projectId, canEdit, compact = false }: { projectId: string; canEdit: boolean; compact?: boolean }) {
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<string[]>([]);
  const itemsRef = useRef<string[]>([]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  const [voice, setVoice] = useState(false);
  const [lang, setLang] = useState("en-US");
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const voiceOn = useRef(false);
  const listenRef = useRef<() => void>(() => {});
  const sendRef = useRef<(t: string) => Promise<void>>(async () => {});

  const load = useCallback(() => {
    api<Msg[]>(`/api/projects/${projectId}/chat`).then(setMsgs).catch(() => {});
  }, [projectId]);

  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    load();
    api<{ name: string }[]>(`/api/projects/${projectId}/agents`).then((a) => setNames(a.map((x) => x.name))).catch(() => {});
  }, [load, projectId]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [msgs]);

  async function sendText(content: string) {
    const attachments = itemsRef.current;
    if (!content.trim() && !attachments.length) return;
    setItems([]);
    setError("");
    setBusy(true);
    const seen = new Set(msgs.map((m) => m.id));
    // show the Chairman's message immediately; agents reply when the request returns
    setMsgs((m) => [...m, { id: "tmp", authorType: "CHAIRMAN", authorName: "You", content, attachments: attachments.length ? JSON.stringify(attachments) : "", createdAt: new Date().toISOString() }]);
    try {
      await api(`/api/projects/${projectId}/chat`, "POST", { content, attachments });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
    const fresh = await api<Msg[]>(`/api/projects/${projectId}/chat`).catch(() => null);
    if (fresh) {
      setMsgs(fresh);
      if (voiceOn.current) {
        for (const m of fresh.filter((x) => x.authorType === "AGENT" && !seen.has(x.id))) await speak(`${m.authorName}. ${m.content}`, lang);
      }
    }
    setBusy(false);
  }
  useEffect(() => {
    sendRef.current = sendText;
  });

  function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text;
    setText("");
    void sendText(t);
  }

  const listen = useCallback(() => {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const R = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!R) {
      setError("Voice needs Chrome or Edge (speech recognition is not supported in this browser).");
      setVoice(false);
      voiceOn.current = false;
      return;
    }
    const r = new R();
    r.lang = lang;
    r.continuous = false;
    r.interimResults = false;
    let heard = "";
    r.onresult = (e) => {
      heard = Array.from(e.results).map((x) => x[0].transcript).join(" ").trim();
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setError("Microphone permission was denied.");
        voiceOn.current = false;
        setVoice(false);
      }
    };
    r.onend = async () => {
      setListening(false);
      if (!voiceOn.current) return;
      if (heard) await sendRef.current(heard);
      if (voiceOn.current) listenRef.current();
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      /* already started */
    }
  }, [lang]);
  useEffect(() => {
    listenRef.current = listen;
  }, [listen]);

  function toggleVoice() {
    if (voice) {
      voiceOn.current = false;
      setVoice(false);
      rec.current?.stop();
      window.speechSynthesis?.cancel();
    } else {
      voiceOn.current = true;
      setVoice(true);
      listen();
    }
  }

  useEffect(() => () => {
    voiceOn.current = false;
    rec.current?.stop();
    window.speechSynthesis?.cancel();
  }, []);

  async function startBuild() {
    setError("");
    setBusy(true);
    try {
      const run = await api<{ id: string }>(`/api/projects/${projectId}/chat/start`, "POST");
      router.push(`/runs/${run.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <h2 className="mb-1 font-medium">Team chat</h2>
      <p className="mb-3 text-sm text-zinc-500">
        {compact ? <>Same chat as in the project: your earlier conversation is here. While the team is working, whatever you write is also handed to the CEO live. Use Voice to talk.</> : <>Group chat with the whole team. Tag <b>@all</b> or any agent (e.g. @Developer); with no tag the CEO and CTO reply. Paste your SRS, then press <b>Start build</b>. If a build is running, your message is handed to the CEO live.</>}
      </p>
      <div className="max-h-96 space-y-2 overflow-y-auto rounded-md bg-zinc-50 p-3 dark:bg-zinc-900">
        {msgs.length === 0 && <p className="text-sm text-zinc-500">No messages yet. Say hello or paste your SRS.</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`flex ${m.authorType === "CHAIRMAN" ? "justify-end" : ""}`}>
            <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.authorType === "CHAIRMAN" ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900" : "border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-800"}`}>
              <div className="mb-0.5 text-xs opacity-70">{m.authorName}</div>
              <div className="whitespace-pre-wrap break-words">{m.content}</div>
              {parseAtt(m.attachments).map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                /\.(png|jpe?g|gif|webp)$/i.test(p) ? <img key={p} src={withBase(`/api/projects/${projectId}/asset?path=${encodeURIComponent(p)}`)} alt="Attachment" className="mt-2 max-h-48 rounded-md" /> : <a key={p} href={withBase(`/api/projects/${projectId}/asset?path=${encodeURIComponent(p)}`)} target="_blank" className="mt-2 block text-xs underline">{p.split("/").pop()}</a>
              ))}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-zinc-500">The team is replying…</p>}
        <div ref={end} />
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {canEdit && (
        <form onSubmit={send} className="mt-3 space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            placeholder="Message the CEO & CTO, or paste your SRS…"
            className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          />
          <AttachBar projectId={projectId} items={items} onChange={setItems} disabled={busy} />
          <div className="flex flex-wrap items-center gap-1 text-xs">
            <span className="text-zinc-500">Tag:</span>
            {["all", ...names].map((n) => (
              <button type="button" key={n} onClick={() => setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}@${n} `)} className="rounded-full border border-zinc-300 px-2 py-0.5 dark:border-zinc-700">@{n}</button>
            ))}
            <span className="text-zinc-500">· no tag = CEO &amp; CTO reply</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={toggleVoice} className={`rounded-md border px-3 py-2 text-sm font-medium ${voice ? "border-red-500 bg-red-50 text-red-700" : "border-zinc-300"}`}>
              {voice ? (listening ? "🎙 Listening… (tap to stop)" : busy ? "💬 Team replying…" : "🎙 Voice on (tap to stop)") : "🎙 Voice chat"}
            </button>
            <select value={lang} onChange={(e) => setLang(e.target.value)} disabled={voice} className="rounded-md border border-zinc-300 bg-transparent px-2 py-2 text-sm">
              <option value="en-US">English</option>
              <option value="bn-BD">বাংলা</option>
              <option value="hi-IN">हिन्दी</option>
            </select>
            <button disabled={busy} className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">Send</button>
            {!compact && (
              <button type="button" onClick={startBuild} disabled={busy || msgs.length === 0} className="rounded-md border border-emerald-600 px-3 py-2 text-sm font-medium text-emerald-700 disabled:opacity-50">
                Start build from this chat
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
