"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

type Person = { id: string; name: string; persona: string; role: string; parentId: string | null };
type Entry = { affiliate?: boolean; teamId: string; id: string; label: string; type: string; url: string; username: string; port: number | null; loginUrl: string; siteUrl: string; rootDir: string; notes: string; hasSecret: boolean };

const input = "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900";

const TYPES: { id: string; name: string; help: string }[] = [
  { id: "wordpress", name: "WordPress (recommended)", help: "In WordPress go to Users → Profile → Application Passwords, add one called “AigentG” and paste it here (with the username). Agents can read and edit pages, posts, media, SEO fields and settings through the official REST API without ever knowing your real password. Use an Editor or Administrator account." },
  { id: "login", name: "Admin login (any CMS / dashboard)", help: "Username and password of the admin panel (Shopify, Wix, Webflow, custom CMS…). A real browser logs in for the agent; the agent never sees the password. Sites with 2FA or CAPTCHA cannot be automated: create a separate staff account without them if the platform allows." },
  { id: "ftp", name: "FTP / FTPS hosting", help: "Host, username and password from your hosting panel. Agents can list, read and (with your approval) write files inside the folder you allow. Old files are backed up before being overwritten." },
  { id: "sftp", name: "SFTP / SSH hosting", help: "Host, port (usually 22), username and password, or paste a private key instead of the password. Confined to the folder you allow." },
  { id: "gsc", name: "Google Search Console", help: "For real SEO data. In Google Cloud create a service account, enable the Search Console API, download its JSON key and paste it here. Then in Search Console → Settings → Users add the service account’s email as a user. The property looks like sc-domain:example.com or https://example.com/." },
];

export default function AccessVault({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const [rows, setRows] = useState<Entry[]>([]);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Entry | null>(null);
  const [type, setType] = useState("wordpress");
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [people, setPeople] = useState<Person[]>([]);

  const load = useCallback(() => {
    api<Entry[]>(`/api/projects/${projectId}/access`).then(setRows).catch(() => {});
  }, [projectId]);
  useEffect(() => load(), [load]);
  useEffect(() => {
    api<Person[]>(`/api/projects/${projectId}/agents`).then(setPeople).catch(() => {});
  }, [projectId]);

  const t = TYPES.find((x) => x.id === type)!;
  const v = (e: HTMLFormElement, k: string) => ((e.elements.namedItem(k) as HTMLInputElement | null)?.value ?? "").trim();

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = e.currentTarget;
    setError("");
    try {
      const port = Number(v(f, "port"));
      await api(`/api/projects/${projectId}/access`, "POST", {
        id: edit?.id, label: v(f, "label"), type, url: v(f, "url"), username: v(f, "username"), secret: (f.elements.namedItem("secret") as HTMLInputElement).value || undefined,
        port: port || undefined, loginUrl: v(f, "loginUrl") || undefined, siteUrl: v(f, "siteUrl") || undefined, rootDir: v(f, "rootDir") || undefined, notes: v(f, "notes"), teamId: v(f, "teamId") || undefined, affiliate: (f.elements.namedItem("affiliate") as HTMLInputElement | null)?.checked || undefined,
      });
      setOpen(false);
      setEdit(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  async function test(id: string) {
    setBusy(id);
    setMsg((m) => ({ ...m, [id]: { ok: true, text: "Testing…" } }));
    try {
      const r = await api<{ ok: boolean; message: string }>(`/api/projects/${projectId}/access/test`, "POST", { id });
      setMsg((m) => ({ ...m, [id]: { ok: r.ok, text: r.message } }));
    } catch (err) {
      setMsg((m) => ({ ...m, [id]: { ok: false, text: err instanceof Error ? err.message : "Failed" } }));
    }
    setBusy("");
  }

  async function remove(e: Entry) {
    if (!confirm(`Remove "${e.label}"? The team will lose this access.`)) return;
    try {
      setRows(await api<Entry[]>(`/api/projects/${projectId}/access?id=${e.id}`, "DELETE"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  const startEdit = (e: Entry | null) => {
    setEdit(e);
    setType(e?.type ?? "wordpress");
    setOpen(true);
  };

  return (
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Website access <span className="text-xs font-normal text-zinc-500">so the team can really work on your site</span></h2>
        {canManage && <button onClick={() => (open ? (setOpen(false), setEdit(null)) : startEdit(null))} className={btn}>{open ? "Cancel" : "+ Add access"}</button>}
      </div>
      <p className="mt-1 text-xs text-zinc-500">
        Credentials are encrypted and only used by the server on the team’s behalf: agents can use them but never read them, and every change to a live site waits for your approval. Tip: give the AI its own account with only the permissions it needs; you can revoke it any time.
      </p>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

      {open && canManage && (
        <form key={edit?.id ?? "new"} onSubmit={save} className="mt-3 space-y-2 rounded-md bg-zinc-50 p-3 dark:bg-zinc-900">
          <select value={type} onChange={(e) => setType(e.target.value)} disabled={!!edit} className={input}>
            {TYPES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <p className="text-xs text-zinc-500">{t.help}</p>
          <input name="label" defaultValue={edit?.label ?? ""} placeholder="Label (e.g. Main website, Client hosting)" required className={input} />
          {type !== "gsc" && <input name="url" defaultValue={edit?.url ?? ""} placeholder={type === "ftp" || type === "sftp" ? "Host (e.g. ftp.example.com)" : "Site address (https://example.com)"} required className={input} />}
          {type !== "gsc" && <input name="username" defaultValue={edit?.username ?? ""} placeholder={type === "wordpress" ? "WordPress username" : "Username"} required className={input} />}
          {type === "gsc" ? (
            <>
              <input name="siteUrl" defaultValue={edit?.siteUrl ?? ""} placeholder="Property (sc-domain:example.com or https://example.com/)" required className={input} />
              <textarea name="secret" rows={5} placeholder={edit?.hasSecret ? "Key saved (leave blank to keep)" : "Paste the service-account JSON"} className={input + " font-mono text-xs"} />
            </>
          ) : (
            <input name="secret" type="password" autoComplete="new-password" placeholder={edit?.hasSecret ? "Saved (leave blank to keep)" : type === "wordpress" ? "Application password" : type === "sftp" ? "Password or private key" : "Password"} className={input} />
          )}
          {(type === "ftp" || type === "sftp") && (
            <div className="grid gap-2 sm:grid-cols-2">
              <input name="port" type="number" defaultValue={edit?.port ?? ""} placeholder={type === "sftp" ? "Port (22)" : "Port (21)"} className={input} />
              <input name="rootDir" defaultValue={edit?.rootDir ?? ""} placeholder="Allowed folder (e.g. /public_html)" className={input} />
            </div>
          )}
          {type === "login" && <input name="loginUrl" defaultValue={edit?.loginUrl ?? ""} placeholder="Login page (if not the site address), e.g. https://example.com/admin" className={input} />}
          <label className="block text-xs font-medium">Who can use this access?</label>
          <select name="teamId" defaultValue={edit?.teamId ?? ""} className={input}>
            <option value="">Everyone in this project</option>
            {people.filter((p) => people.some((c) => c.parentId === p.id)).map((p) => <option key={p.id} value={p.id}>Only {p.persona || p.name} ({p.name}) and their team</option>)}
          </select>
          <p className="text-xs text-zinc-500">Choose the team head, e.g. your SEO Lead, so only the SEO team can touch this site. Their whole team inherits it; other teams cannot see or use it.</p>
          {(type === "login" || type === "wordpress") && (
            <label className="flex items-start gap-2 text-xs">
              <input name="affiliate" type="checkbox" defaultChecked={edit?.affiliate ?? false} className="mt-0.5" />
              <span><b>The Amazon affiliate team may publish on this site without asking me.</b> Only through its checked publishing step; every other change still waits for your approval. Write below where products are created: the page address, what goes in which box, and the publish button. Use a separate account that can only manage products and blog posts.</span>
            </label>
          )}
          <textarea name="notes" rows={5} maxLength={4000} defaultValue={edit?.notes ?? ""} placeholder="Rules for the team, e.g. “Only edit blog posts and SEO titles. Never touch the checkout or theme files.”" className={input} />
          <button className={btn}>{edit ? "Save changes" : "Save access"}</button>
        </form>
      )}

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">No access given yet. Add your website login (WordPress is the easiest) so agents can read your site and make real changes.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.label}</span>
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] dark:bg-zinc-800">{TYPES.find((x) => x.id === r.type)?.name.split(" (")[0] ?? r.type}</span>
                <span className="text-xs text-zinc-500">{r.siteUrl || r.url}{r.username ? ` · ${r.username}` : ""} · 🔒 {r.hasSecret ? "secret stored" : "no secret"}</span>
                {canManage && (
                  <span className="ml-auto flex gap-3 text-xs">
                    <button disabled={busy === r.id} onClick={() => test(r.id)} className="underline">Test</button>
                    <button onClick={() => startEdit(r)} className="underline">Edit</button>
                    <button onClick={() => remove(r)} className="text-red-600 underline">Remove</button>
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-zinc-500">Used by: {r.teamId ? (() => { const p = people.find((x) => x.id === r.teamId); return p ? `${p.persona || p.name} (${p.name}) and their team` : "a team that no longer exists"; })() : "everyone in the project"}</div>
              {r.notes && <div className="mt-1 text-xs text-zinc-500">Rules: {r.notes}</div>}
              {msg[r.id] && <div className={`mt-1 text-xs ${msg[r.id].ok ? "text-emerald-700" : "text-red-600"}`}>{msg[r.id].text}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
