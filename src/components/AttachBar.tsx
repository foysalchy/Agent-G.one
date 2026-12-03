"use client";

import { useEffect, useRef, useState } from "react";
import { withBase } from "@/lib/basePath";

const IMG = /\.(png|jpe?g|gif|webp)$/i;

async function upload(projectId: string, files: File[], folder: "assets" | "screenshots") {
  const fd = new FormData();
  files.forEach((f) => fd.append("file", f));
  fd.append("folder", folder);
  const res = await fetch(withBase(`/api/projects/${projectId}/upload`), { method: "POST", body: fd });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error ?? "Upload failed");
  return (j.saved as { path: string }[]).map((s) => s.path);
}

/** Attach files and share your screen: a live preview with "Send snapshot", which the agents can then actually see. */
export default function AttachBar({ projectId, items, onChange, disabled }: { projectId: string; items: string[]; onChange: (items: string[]) => void; disabled?: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setSharing(false);
  };
  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);

  useEffect(() => {
    if (sharing && video.current && stream.current) video.current.srcObject = stream.current;
  }, [sharing]);

  async function pick(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setError("");
    try {
      onChange([...items, ...(await upload(projectId, Array.from(list), "assets"))].slice(-4));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    }
    setBusy(false);
    if (file.current) file.current.value = "";
  }

  async function share() {
    setError("");
    if (!navigator.mediaDevices?.getDisplayMedia) return setError("Screen sharing is not supported in this browser (use Chrome or Edge).");
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true });
      stream.current = s;
      s.getVideoTracks()[0].addEventListener("ended", stop);
      setSharing(true);
    } catch {
      /* user cancelled the picker */
    }
  }

  async function snapshot() {
    const v = video.current;
    if (!v || !v.videoWidth) return setError("The shared screen is not ready yet, try again in a second.");
    setBusy(true);
    setError("");
    try {
      const c = document.createElement("canvas");
      const scale = Math.min(1, 1600 / v.videoWidth);
      c.width = Math.round(v.videoWidth * scale);
      c.height = Math.round(v.videoHeight * scale);
      c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
      if (!blob) throw new Error("Could not capture the screen");
      const [p] = await upload(projectId, [new File([blob], `screen-${Date.now()}.png`, { type: "image/png" })], "screenshots");
      onChange([...items, p].slice(-4));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Capture failed");
    }
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" disabled={disabled || busy} onClick={() => file.current?.click()} className="rounded-md border border-zinc-300 px-2.5 py-1.5 dark:border-zinc-700">📎 Attach file</button>
        {sharing ? (
          <>
            <button type="button" disabled={busy} onClick={snapshot} className="rounded-md border border-[var(--accent)] px-2.5 py-1.5 font-medium text-[var(--accent)]">📸 Send snapshot of my screen</button>
            <button type="button" onClick={stop} className="rounded-md border border-red-400 px-2.5 py-1.5 text-red-600">Stop sharing</button>
          </>
        ) : (
          <button type="button" disabled={disabled || busy} onClick={share} className="rounded-md border border-zinc-300 px-2.5 py-1.5 dark:border-zinc-700">🖥 Share my screen</button>
        )}
        <input ref={file} type="file" multiple hidden onChange={(e) => pick(e.target.files)} />
        {busy && <span className="text-zinc-500">Uploading…</span>}
      </div>
      {sharing && (
        <div className="overflow-hidden rounded-md border border-zinc-300 dark:border-zinc-700">
          <video ref={video} autoPlay muted playsInline className="max-h-40 w-full bg-black object-contain" />
          <p className="bg-zinc-100 px-2 py-1 text-[11px] text-zinc-500 dark:bg-zinc-900">Live preview of what you are sharing. Agents see a picture when you press “Send snapshot”, not a live video.</p>
        </div>
      )}
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {items.map((p) => (
            <li key={p} className="flex items-center gap-1 rounded-md border border-zinc-300 bg-white py-0.5 pl-0.5 pr-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900">
              {IMG.test(p) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={withBase(`/api/projects/${projectId}/asset?path=${encodeURIComponent(p)}`)} alt="" className="h-8 w-8 rounded object-cover" />
              ) : (
                <span className="px-1.5" aria-hidden>▤</span>
              )}
              <span className="max-w-32 truncate">{p.split("/").pop()}</span>
              <button type="button" onClick={() => onChange(items.filter((x) => x !== p))} aria-label="Remove attachment" className="text-zinc-400">✕</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
