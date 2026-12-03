"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
};

/**
 * Hands-free voice conversation in the browser (Chrome/Edge): listens, hands each sentence to onHeard,
 * and can read replies aloud. Listening pauses while it is speaking so it never hears itself.
 */
export function useVoice(lang: string, onHeard: (text: string) => void | Promise<void>) {
  const [on, setOn] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const rec = useRef<Recognition | null>(null);
  const onRef = useRef(false);
  const speaking = useRef(0);
  const heardRef = useRef(onHeard);
  const startRef = useRef<() => void>(() => {});

  useEffect(() => {
    heardRef.current = onHeard;
  });

  const listen = useCallback(() => {
    if (!onRef.current || speaking.current > 0) return;
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const R = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!R) {
      setError("Voice needs Chrome or Edge (speech recognition is not supported in this browser).");
      onRef.current = false;
      setOn(false);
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
        onRef.current = false;
        setOn(false);
      }
    };
    r.onend = async () => {
      setListening(false);
      if (!onRef.current) return;
      if (heard) await heardRef.current(heard);
      if (onRef.current) startRef.current();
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
    startRef.current = listen;
  }, [listen]);

  const toggle = useCallback(() => {
    if (onRef.current) {
      onRef.current = false;
      setOn(false);
      rec.current?.stop();
      window.speechSynthesis?.cancel();
      speaking.current = 0;
    } else {
      setError("");
      onRef.current = true;
      setOn(true);
      listen();
    }
  }, [listen]);

  /** Reads text aloud (only while voice mode is on). Resolves when finished. */
  const say = useCallback(
    (text: string) =>
      new Promise<void>((resolve) => {
        if (!onRef.current || !window.speechSynthesis) return resolve();
        speaking.current++;
        rec.current?.stop();
        const u = new SpeechSynthesisUtterance(text.replace(/[*_`#>-]+/g, " ").slice(0, 600));
        u.lang = lang;
        const done = () => {
          speaking.current = Math.max(0, speaking.current - 1);
          if (speaking.current === 0 && onRef.current) startRef.current();
          resolve();
        };
        u.onend = done;
        u.onerror = done;
        window.speechSynthesis.speak(u);
      }),
    [lang],
  );

  useEffect(
    () => () => {
      onRef.current = false;
      rec.current?.stop();
      window.speechSynthesis?.cancel();
    },
    [],
  );

  return { on, listening, error, toggle, say };
}
