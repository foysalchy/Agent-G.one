"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

type Google = { clientId: string; hasSecret: boolean; connected: boolean; email: string; services: string[]; granted: string[]; allowAutoSend: boolean } | null;

const input = "w-full rounded-lg border border-line px-3.5 py-2.5 text-sm";
const code = "break-all rounded bg-zinc-100 px-1 dark:bg-zinc-800";
const SVC = "searchconsole";

/** One-button Search Console: sign in on Google's own page; the app never sees the Gmail password. */
export default function SearchConsoleConnect({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const [g, setG] = useState<Google | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!canManage) return;
    api<{ google: Google }>(`/api/projects/${projectId}/integrations`).then((v) => setG(v.google)).catch((e) => setMsg({ ok: false, text: e.message }));
  }, [projectId, canManage]);

  if (!canManage) return null;
  const connected = !!g?.connected && g.granted.includes(SVC) && g.services.includes(SVC);

  // keeps whatever else was already allowed (Gmail, Drive…) and adds Search Console
  async function connect(clientId: string, clientSecret?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/projects/${projectId}/integrations`, "PATCH", { google: { clientId, clientSecret, services: [...new Set([...(g?.services ?? []), SVC])], allowAutoSend: g?.allowAutoSend ?? false } });
      // a real page load on purpose: this API route redirects to Google
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/api/projects/${projectId}/google/connect`);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" });
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ sites: string[] }>(`/api/projects/${projectId}/google/search-console`);
      setMsg(r.sites.length ? { ok: true, text: `Working. Websites this account can see: ${r.sites.join(", ")}` } : { ok: false, text: "Connected, but this Google account has no website in Search Console. Connect with the Gmail that owns the property." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" });
    }
    setBusy(false);
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <section className="rounded-lg border border-line">
      <h2 className="font-medium">
        Google Search Console <span className="text-xs font-normal text-zinc-500">real SEO data, read only</span>
        {connected && <span className="ml-2 text-sm text-emerald-600">● connected{g?.email ? ` as ${g.email}` : ""}</span>}
      </h2>
      <p className="mt-1 text-xs text-zinc-500">You sign in on Google&apos;s own page with your Gmail. Your password never reaches this app, and the team can only read Search Console, never change it.</p>

      {g === undefined ? null : connected ? (
        <button onClick={test} disabled={busy} className="mt-3 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Checking…" : "Test connection"}</button>
      ) : g?.clientId && g.hasSecret ? (
        <button onClick={() => connect(g.clientId)} disabled={busy} className="mt-3 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Opening Google…" : "Connect Google"}</button>
      ) : (
        <>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-medium text-accent">One-time setup: where do I get the two codes?</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-zinc-500">
              <li>Open console.cloud.google.com and create a project.</li>
              <li>APIs &amp; Services → Library → <b>Google Search Console API</b> → Enable.</li>
              <li>OAuth consent screen: choose External, fill the app name and your email, then publish it (<b>In production</b>), otherwise the connection expires after 7 days.</li>
              <li>Credentials → Create credentials → <b>OAuth client ID</b> → Web application.</li>
              <li>Authorized redirect URI: <code className={code}>{origin}/api/google/callback</code></li>
              <li>Copy the client ID and client secret into the boxes below. Google may warn that the app is unverified; it is your own app.</li>
            </ol>
          </details>
          <form
            className="mt-3 grid gap-2 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void connect(String(f.get("clientId")).trim(), String(f.get("clientSecret")).trim());
            }}
          >
            <input name="clientId" required defaultValue={g?.clientId ?? ""} placeholder="OAuth client ID" aria-label="OAuth client ID" autoComplete="off" className={input} />
            <input name="clientSecret" type="password" required placeholder="OAuth client secret" aria-label="OAuth client secret" autoComplete="off" className={input} />
            <div><button disabled={busy} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Opening Google…" : "Save and connect Google"}</button></div>
          </form>
        </>
      )}
      {msg && <p role="status" className={`mt-2 break-words text-sm ${msg.ok ? "text-emerald-600" : "text-red-500"}`}>{msg.text}</p>}
    </section>
  );
}
