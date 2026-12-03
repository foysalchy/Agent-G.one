"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import AddWebsites from "./AddWebsites";

type Lead = { id: string; contactName: string; contactTitle: string; emailStatus: string; ownerAgent: string; name: string; website: string; email: string; phone: string; rating: number | null; reviews: number | null; status: string; opportunity: string; notes: string };
type Mail = { id: string; direction: string; agentName: string; address: string; subject: string; body: string; createdAt: string };

const STATUSES = ["NEW", "CONTACTED", "REPLIED", "MEETING", "WON", "LOST", "DO_NOT_CONTACT"];

export default function Leads({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [mails, setMails] = useState<Mail[]>([]);
  const [tab, setTab] = useState<"leads" | "mail">("leads");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<{ leads: Lead[]; emails: Mail[] }>(`/api/projects/${projectId}/leads`).then((r) => { setLeads(r.leads); setMails(r.emails); }).catch(() => {});
  }, [projectId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  async function setStatus(id: string, status: string) {
    setError("");
    try {
      await api(`/api/leads/${id}`, "PATCH", { status });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  const add = canEdit && <AddWebsites projectId={projectId} onAdded={load} />;
  if (!leads.length && !mails.length)
    return (
      <div className="space-y-6">
      {add}
      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-1 font-medium">Sales pipeline</h2>
        <p className="text-sm text-zinc-500">No leads yet. Add a Lead Gen &amp; Sales team under your CEO (Team → Add people), set up a schedule (Automation) or tell the CEO to find clients, and every business the team saves will show up here with its owner, contact and email status.</p>
      </section>
      </div>
    );
  return (
    <div className="space-y-6">
    {add}
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="mb-3 flex items-center gap-3">
        <h2 className="font-medium">Sales pipeline</h2>
        {(["leads", "mail"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-full border px-3 py-0.5 text-xs ${tab === t ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300"}`}>
            {t === "leads" ? `Leads (${leads.length})` : `Email log (${mails.length})`}
          </button>
        ))}
      </div>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      {tab === "leads" ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr><th className="pb-1 pr-3">Business</th><th className="pr-3">Opportunity</th><th className="pr-3">Reviews</th><th className="pr-3">Contact</th><th className="pr-3">Owner</th><th>Status</th></tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id} className="border-t border-zinc-200 align-top dark:border-zinc-800">
                  <td className="py-2 pr-3 font-medium">{l.name}<div className="text-xs font-normal text-zinc-500">{l.website || "no website"}</div></td>
                  <td className="pr-3">{l.opportunity || "–"}</td>
                  <td className="pr-3">{l.rating ? `★${l.rating} (${l.reviews ?? 0})` : "–"}</td>
                  <td className="pr-3 text-xs">{l.contactName ? <div className="font-medium">{l.contactName}{l.contactTitle ? ` (${l.contactTitle})` : ""}</div> : null}{l.email || "no email"} <span className={`rounded px-1 ${l.emailStatus === "verified" ? "bg-emerald-100 text-emerald-800" : l.emailStatus === "risky" ? "bg-amber-100 text-amber-800" : l.emailStatus === "unchecked" ? "bg-zinc-100 text-zinc-600" : "bg-red-100 text-red-700"}`}>{l.emailStatus}</span><div>{l.phone}</div></td>
                  <td className="pr-3 text-xs">{l.ownerAgent || "-"}</td>
                  <td>
                    <select value={l.status} disabled={!canEdit} onChange={(e) => setStatus(l.id, e.target.value)} className="rounded-md border border-zinc-300 bg-transparent px-1 py-0.5 text-xs">
                      {STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="space-y-2">
          {mails.map((m) => (
            <li key={m.id} className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
              <div className="mb-1 flex gap-2 text-xs text-zinc-500">
                <span className={`rounded px-1.5 font-medium ${m.direction === "OUT" ? "bg-blue-100 text-blue-800" : "bg-emerald-100 text-emerald-800"}`}>{m.direction === "OUT" ? "SENT" : "REPLY"}</span>
                {m.direction === "OUT" ? `${m.agentName} → ` : "from "}{m.address}
                <span className="ml-auto">{new Date(m.createdAt).toLocaleString()}</span>
              </div>
              <div className="font-medium">{m.subject}</div>
              <div className="mt-1 whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">{m.body.length > 600 ? m.body.slice(0, 600) + "…" : m.body}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
    </div>
  );
}
