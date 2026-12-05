"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { Company } from "@/lib/company";
import { withBase } from "@/lib/basePath";

const input = "w-full rounded-lg border border-line px-3.5 py-2.5 text-sm";

const FIELDS: { key: keyof Company; label: string; hint: string; rows?: number }[] = [
  { key: "name", label: "Company name", hint: "e.g. Bhaiya Soft" },
  { key: "website", label: "Website link", hint: "https://…" },
  { key: "about", label: "About the company", hint: "What you do, experience, past work", rows: 3 },
  { key: "services", label: "Services and prices", hint: "e.g. Business website $300-800, SEO $150 a month (prices are never mailed without your approval)", rows: 4 },
  { key: "brand", label: "Brand", hint: "How to sound, colours, style, what never to say", rows: 2 },
  { key: "clients", label: "Ideal clients", hint: "e.g. clinics, restaurants, online shops" },
  { key: "location", label: "Our own office address", hint: "e.g. Dhaka, Bangladesh. Countries to find clients in are chosen in Autopilot." },
  { key: "meetings", label: "Meeting times or booking link", hint: "e.g. Sun-Thu 3pm-6pm" },
  { key: "promise", label: "Promise to clients", hint: "What the team may guarantee in mail, e.g. Google PageSpeed 95+ on all four scores", rows: 3 },
];

export default function CompanyProfile({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const [company, setCompany] = useState<Company | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/api/projects/${projectId}/company`;

  useEffect(() => {
    api<Company>(url).then(setCompany).catch((e) => setMsg({ ok: false, text: e.message }));
  }, [url]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api(url, "PUT", company);
      setMsg({ ok: true, text: "Saved. Every agent uses this from the next task on." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Failed" });
    }
    setBusy(false);
  }

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setMsg(null);
    const form = new FormData();
    for (const f of Array.from(list)) form.append("file", f);
    const res = await fetch(withBase(`/api/projects/${projectId}/upload`), { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? { ok: true, text: `Uploaded ${data.saved.length} file(s) to assets/.${data.failed?.length ? ` Not accepted: ${data.failed.join("; ")}` : ""}` } : { ok: false, text: data.error ?? "Upload failed" });
  }

  return (
    <section className="rounded-lg border border-line">
      <h2 className="text-lg">Company profile</h2>
      <p className="mb-4 text-sm text-zinc-500">Fill this once. The whole team uses it for proposals, emails and the work itself.</p>
      {company && (
        <form onSubmit={save} className="space-y-3">
          {FIELDS.map((f) => {
            const props = { value: company[f.key], placeholder: f.hint, disabled: !canEdit, maxLength: f.rows ? 3000 : 300, className: input, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setCompany({ ...company, [f.key]: e.target.value }) };
            return (
              <label key={f.key} className="block text-sm">
                <span className="mb-1 block font-medium">{f.label}</span>
                {f.rows ? <textarea rows={f.rows} {...props} /> : <input {...props} />}
              </label>
            );
          })}
          {canEdit && <button disabled={busy} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>}
        </form>
      )}
      {canEdit && (
        <label className="mt-4 block text-sm">
          <span className="mb-1 block font-medium">Logo and brand files</span>
          <input type="file" multiple onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} className="text-sm" />
        </label>
      )}
      {msg && <p role="status" className={`mt-3 break-words text-sm ${msg.ok ? "text-emerald-600" : "text-red-500"}`}>{msg.text}</p>}
    </section>
  );
}
