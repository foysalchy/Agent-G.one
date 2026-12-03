"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

export type Mail = { id: string; leadId: string | null; direction: string; agentName: string; address: string; subject: string; body: string; createdAt: string };
type Detail = { lead: { name: string; website: string; email: string; emailStatus: string; phone: string; status: string; opportunity: string; ownerAgent: string; contactName: string; contactTitle: string; notes: string; source: string; createdAt: string }; emails: Mail[] };

export function MailCard({ m, title }: { m: Mail; title?: React.ReactNode }) {
  const out = m.direction === "OUT";
  return (
    <li className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
        <span className={`rounded px-1.5 font-medium ${out ? "bg-blue-100 text-blue-800" : "bg-emerald-100 text-emerald-800"}`}>{out ? "SENT" : "REPLY"}</span>
        {out ? `${m.agentName || "Team"} → ${m.address}` : `from ${m.address}`}
        <span className="ml-auto">{new Date(m.createdAt).toLocaleString()}</span>
      </div>
      {title}
      <div className="font-medium">{m.subject}</div>
      <div className="mt-1 whitespace-pre-wrap break-words text-zinc-600 dark:text-zinc-400">{m.body}</div>
    </li>
  );
}

/** Everything about one business: who it is and the whole mail conversation, oldest first. */
export default function LeadDetail({ leadId, onClose }: { leadId: string; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => api<Detail>(`/api/leads/${leadId}`).then((x) => { setD(x); setError(""); }).catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
    void load();
    const t = setInterval(load, 10_000);
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(t);
      window.removeEventListener("keydown", key);
    };
  }, [leadId, onClose]);

  const l = d?.lead;
  const facts: [string, string][] = l
    ? [
        ["Status", l.status],
        ["Website", l.website || "no website"],
        ["Email", l.email ? `${l.email} (${l.emailStatus})` : "no email"],
        ["Phone", l.phone || "-"],
        ["Contact", l.contactName ? `${l.contactName}${l.contactTitle ? ` (${l.contactTitle})` : ""}` : "-"],
        ["Handled by", l.ownerAgent || "-"],
        ["Why this lead", l.opportunity || "-"],
        ["Found", `${new Date(l.createdAt).toLocaleString()}${l.source ? ` · ${l.source}` : ""}`],
      ]
    : [];

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/60" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label="Lead details" className="h-full w-full max-w-2xl overflow-y-auto bg-white p-5 shadow-xl dark:bg-zinc-950" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold">{l?.name ?? "Loading…"}</h2>
          <button onClick={onClose} className="rounded-md border border-zinc-300 px-3 py-1 text-sm dark:border-zinc-700">Close</button>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
        {d && (
          <>
            <dl className="mt-3 grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-zinc-500">{k}</dt>
                  <dd className="break-words">{v}</dd>
                </div>
              ))}
            </dl>
            {d.lead.notes && <p className="mt-3 whitespace-pre-wrap rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">{d.lead.notes}</p>}
            <h3 className="mb-2 mt-5 font-medium">Mail history ({d.emails.length})</h3>
            {d.emails.length ? (
              <ul className="space-y-2">{d.emails.map((m) => <MailCard key={m.id} m={m} />)}</ul>
            ) : (
              <p className="text-sm text-zinc-500">Nothing has been sent to this business yet.</p>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
