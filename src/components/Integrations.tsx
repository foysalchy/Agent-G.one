"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { withBase } from "@/lib/basePath";

type View = {
  github: { repo: string; branch: string; hasToken: boolean } | null;
  email: { fromName: string; fromEmail: string; signature: string; dailyCap: number; officeStart: number; officeEnd: number; timezone: string; smtpHost: string; smtpPort: number; smtpUser: string; hasSmtpPass: boolean; imapHost: string; imapPort: number; hasImap: boolean } | null;
  hasSerpKey: boolean;
  hasPagespeedKey: boolean;
  amazonTag: string;
  hasCjKey: boolean;
  google: { clientId: string; hasSecret: boolean; connected: boolean; email: string; services: string[]; granted: string[]; allowAutoSend: boolean } | null;
  shopify: { shop: string; clientId: string; hasToken: boolean; hasSecret: boolean; allowAuto: boolean } | null;
  fbads: { accountId: string; maxDailyBudget: number; allowAuto: boolean; hasToken: boolean } | null;
};

const input = "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900";
const val = (f: HTMLFormElement, k: string) => ((f.elements.namedItem(k) as HTMLInputElement | null)?.value ?? "").trim();

export default function Integrations({ projectId }: { projectId: string }) {
  const [v, setV] = useState<View | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    api<View>(`/api/projects/${projectId}/integrations`).then(setV).catch((e) => setError(e.message));
    const g = new URLSearchParams(window.location.search).get("google");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (g) { setOpen(true); if (g === "connected") setMsg("Google account connected"); else setError(g); }
  }, [projectId]);

  async function save(body: unknown, label: string) {
    setError("");
    setMsg("");
    try {
      setV(await api<View>(`/api/projects/${projectId}/integrations`, "PATCH", body));
      setMsg(`${label} saved`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  async function push(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const r = await api<{ url: string; files: number }>(`/api/projects/${projectId}/github`, "POST", { message: val(e.currentTarget, "message") || "Update from AigentG" });
      setMsg(`Pushed ${r.files} files → ${r.url}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
    setBusy(false);
  }

  return (
    <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between text-left">
        <span className="font-medium font-serif text-base">Integrations <span className="text-xs font-normal text-zinc-500">Google account · GitHub · Email outreach · Google Maps · Product prices · Facebook Ads (Chairman only)</span></span>
        <span className="text-zinc-500">{open ? "−" : "+"}</span>
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {msg && <p className="mt-2 break-all text-sm text-emerald-700">{msg}</p>}
      {open && v && (
        <div className="mt-4 space-y-6">
          <div>
            <h3 className="mb-1 text-sm font-medium">Google account — Gmail, Drive, Docs, Sheets, Slides, Search Console {v.google?.connected && <span className="text-emerald-600">● connected{v.google.email ? " as " + v.google.email : ""}</span>}</h3>
            <p className="mb-2 text-xs text-zinc-500">
              For a Personal Assistant project. Create an <b>OAuth client</b> (type “Web application”) at console.cloud.google.com → APIs &amp; Services → Credentials, enable the APIs you will tick (Gmail, Drive, Docs, Sheets, Slides, Google Search Console), and add this redirect URI:{" "}
              <code className="rounded bg-zinc-100 px-1 dark:bg-zinc-800">{typeof window !== "undefined" ? window.location.origin : ""}/api/google/callback</code>. On the OAuth consent screen set the status to <b>In production</b> (otherwise Google expires the connection after 7 days; you may see an “unverified app” warning for your own account, that is normal). Then tick what the assistants may use, save, and press Connect.
            </p>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                const services = ["gmail", "drive", "docs", "sheets", "slides", "searchconsole"].filter((s) => (f.elements.namedItem("svc_" + s) as HTMLInputElement).checked);
                void save({ google: { clientId: val(f, "gClientId"), clientSecret: val(f, "gClientSecret") || undefined, services, allowAutoSend: (f.elements.namedItem("autoSend") as HTMLInputElement).checked } }, "Google settings");
                (f.elements.namedItem("gClientSecret") as HTMLInputElement).value = "";
              }}
            >
              <div className="grid gap-2 sm:grid-cols-2">
                <input name="gClientId" defaultValue={v.google?.clientId ?? ""} placeholder="OAuth client id" required className={input} />
                <input name="gClientSecret" type="password" autoComplete="off" placeholder={v.google?.hasSecret ? "Client secret saved (blank = keep)" : "OAuth client secret"} className={input} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {[["gmail", "Gmail (read, draft, send)"], ["drive", "Drive (find & read files)"], ["docs", "Docs"], ["sheets", "Sheets"], ["slides", "Slides (presentations)"], ["searchconsole", "Search Console (read only)"]].map(([k, l]) => (
                  <label key={k} className="flex items-center gap-1.5"><input name={"svc_" + k} type="checkbox" defaultChecked={v.google ? v.google.services.includes(k) : true} />{l}</label>
                ))}
              </div>
              <label className="flex items-start gap-2 text-xs">
                <input name="autoSend" type="checkbox" defaultChecked={v.google?.allowAutoSend ?? false} className="mt-0.5" />
                <span>Let Auto mode send emails from my Gmail without asking me. Off (recommended) = every email send waits for my approval, even in Auto mode. Drafts are always safe.</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button className={btn}>Save Google settings</button>
                {v.google && (
                  <a href={withBase("/api/projects/" + projectId + "/google/connect")} className="rounded-md border border-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--accent)]">
                    {v.google.connected ? "Reconnect Google" : "Connect Google account"}
                  </a>
                )}
                {v.google && <button type="button" onClick={() => save({ google: null }, "Google disconnected")} className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-600">Disconnect</button>}
              </div>
              {v.google?.connected && v.google.services.slice().sort().join() !== v.google.granted.slice().sort().join() && (
                <p className="text-xs text-amber-700">You changed which services are allowed: press “Reconnect Google” so Google can grant the new permissions.</p>
              )}
            </form>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium">GitHub {v.github?.hasToken && <span className="text-emerald-600">● connected</span>}</h3>
            <p className="mb-2 text-xs text-zinc-500">Use a fine-grained personal access token with <b>Contents: read &amp; write</b> (and Administration to let it create the repo). The repo is created private if it does not exist.</p>
            <form
              className="grid gap-2 sm:grid-cols-3"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                void save({ github: { repo: val(f, "repo"), branch: val(f, "branch") || "main", token: val(f, "token") || undefined } }, "GitHub");
                (f.elements.namedItem("token") as HTMLInputElement).value = "";
              }}
            >
              <input name="repo" defaultValue={v.github?.repo ?? ""} placeholder="owner/repo" required className={input} />
              <input name="branch" defaultValue={v.github?.branch ?? "main"} placeholder="branch" className={input} />
              <input name="token" type="password" autoComplete="off" placeholder={v.github?.hasToken ? "Token saved (leave blank to keep)" : "GitHub token"} className={input} />
              <button className={btn}>Save GitHub</button>
            </form>
            {v.github?.hasToken && (
              <form onSubmit={push} className="mt-2 flex gap-2">
                <input name="message" placeholder="Commit message" className={input} />
                <button disabled={busy} className={btn}>{busy ? "Pushing…" : "Push project to GitHub"}</button>
              </form>
            )}
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium">Email outreach {v.email && <span className="text-emerald-600">● configured</span>}</h3>
            <p className="mb-2 text-xs text-zinc-500">
              Agents can send and read mail through your SMTP/IMAP account (e.g. Gmail app password). Every mail gets your signature and a STOP opt-out line, is capped per 24h, and needs your approval unless Auto mode is on. Only email businesses with a genuine, relevant offer; you are responsible for complying with anti-spam law (CAN-SPAM, GDPR, local rules).
            </p>
            <form
              className="grid gap-2 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                void save(
                  {
                    email: {
                      fromName: val(f, "fromName"), fromEmail: val(f, "fromEmail"), signature: val(f, "signature"), dailyCap: Number(val(f, "dailyCap")) || 20, officeStart: Number(val(f, "officeStart")) || 9, officeEnd: Number(val(f, "officeEnd")) || 17, timezone: val(f, "timezone") || "UTC",
                      smtpHost: val(f, "smtpHost"), smtpPort: Number(val(f, "smtpPort")) || 587, smtpUser: val(f, "smtpUser"), smtpPass: val(f, "smtpPass") || undefined,
                      imapHost: val(f, "imapHost") || undefined, imapPort: Number(val(f, "imapPort")) || 993,
                    },
                  },
                  "Email",
                );
                (f.elements.namedItem("smtpPass") as HTMLInputElement).value = "";
              }}
            >
              <input name="fromName" defaultValue={v.email?.fromName ?? ""} placeholder="Sender name" required className={input} />
              <input name="fromEmail" type="email" defaultValue={v.email?.fromEmail ?? ""} placeholder="Sender email" required className={input} />
              <input name="smtpHost" defaultValue={v.email?.smtpHost ?? ""} placeholder="SMTP host (smtp.gmail.com)" required className={input} />
              <input name="smtpPort" type="number" defaultValue={v.email?.smtpPort ?? 587} placeholder="SMTP port" className={input} />
              <input name="smtpUser" defaultValue={v.email?.smtpUser ?? ""} placeholder="Mailbox username" required className={input} />
              <input name="smtpPass" type="password" autoComplete="off" placeholder={v.email?.hasSmtpPass ? "Password saved (blank = keep)" : "Mailbox / app password"} className={input} />
              <input name="imapHost" defaultValue={v.email?.imapHost ?? ""} placeholder="IMAP host (imap.gmail.com) – to read replies" className={input} />
              <input name="imapPort" type="number" defaultValue={v.email?.imapPort ?? 993} placeholder="IMAP port" className={input} />
              <input name="dailyCap" type="number" defaultValue={v.email?.dailyCap ?? 20} placeholder="Max emails per 24h" className={input} />
              <input name="officeStart" type="number" min={0} max={23} defaultValue={v.email?.officeStart ?? 9} placeholder="Send from hour (9)" className={input} />
              <input name="officeEnd" type="number" min={1} max={24} defaultValue={v.email?.officeEnd ?? 17} placeholder="Send until hour (17)" className={input} />
              <input name="timezone" defaultValue={v.email?.timezone ?? "Asia/Dhaka"} placeholder="Timezone (Asia/Dhaka)" className={input + " sm:col-span-2"} />
              <textarea name="signature" required rows={3} defaultValue={v.email?.signature ?? ""} placeholder="Signature with your real name, company and postal address" className={input + " sm:col-span-2"} />
              <button className={btn}>Save email</button>
              {v.email && <button type="button" onClick={() => save({ email: null }, "Email removed")} className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-600">Remove</button>}
            </form>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium">Shopify store {v.shopify && <span className="text-emerald-600">● connected: {v.shopify.shop}</span>}</h3>
            <p className="mb-2 text-xs text-zinc-500">
              At <b>dev.shopify.com</b> create an app, choose Admin API scopes <code>read_products, write_products, read_orders, read_content, write_content, read_publications, write_publications</code>, release the version and install the app on your store. Then paste its <b>Client ID</b> and <b>Client secret</b> here (the app and store must be in the same Shopify organization). If you already have an older custom app with a <code>shpat_</code> token, paste that instead. New products are always drafts; publishing, prices and live edits need your approval.
            </p>
            <form
              className="grid gap-2 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                void save({ shopify: { shop: val(f, "shop"), clientId: val(f, "shClientId") || undefined, clientSecret: val(f, "shSecret") || undefined, token: val(f, "shToken") || undefined, allowAuto: (f.elements.namedItem("shAuto") as HTMLInputElement).checked } }, "Shopify");
                for (const k of ["shSecret", "shToken"]) (f.elements.namedItem(k) as HTMLInputElement).value = "";
              }}
            >
              <input name="shop" defaultValue={v.shopify?.shop ?? ""} placeholder="your-store.myshopify.com" required className={input + " sm:col-span-2"} />
              <input name="shClientId" defaultValue={v.shopify?.clientId ?? ""} placeholder="Client ID" className={input} />
              <input name="shSecret" type="password" autoComplete="off" placeholder={v.shopify?.hasSecret ? "Client secret saved (blank = keep)" : "Client secret"} className={input} />
              <input name="shToken" type="password" autoComplete="off" placeholder={v.shopify?.hasToken ? "Admin token saved (blank = keep)" : "or: Admin API token (older apps)"} className={input + " sm:col-span-2"} />
              <label className="flex items-start gap-2 text-xs sm:col-span-2">
                <input name="shAuto" type="checkbox" defaultChecked={v.shopify?.allowAuto ?? false} className="mt-0.5" />
                <span>Let Auto mode publish products, change prices and edit live content without asking me. Off (recommended) = these always wait for my approval.</span>
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <button className={btn}>Save Shopify</button>
                {v.shopify && <button type="button" onClick={() => api<{ ok: boolean; message: string }>("/api/projects/" + projectId + "/shopify", "POST").then((r) => { setError(r.ok ? "" : r.message); setMsg(r.ok ? r.message : ""); }).catch((er) => setError(er.message))} className="rounded-md border border-zinc-300 px-3 py-2 text-sm">Test</button>}
                {v.shopify && <button type="button" onClick={() => save({ shopify: null }, "Shopify removed")} className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-600">Remove</button>}
              </div>
            </form>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium">Facebook Ads {v.fbads?.hasToken && <span className="text-emerald-600">● connected</span>}</h3>
            <p className="mb-2 text-xs text-zinc-500">
              Needs a Meta access token with <b>ads_read</b> and <b>ads_management</b> (a System User token from Business Settings is best) and your ad account id. The agents can analyse, turn campaigns on/off, set budgets and create paused campaign shells. Creating ad sets and creatives still happens in Ads Manager. <b>The daily budget cap below is enforced by the system, not by the AI.</b>
            </p>
            <form
              className="grid gap-2 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                void save({ fbads: { accountId: val(f, "accountId"), maxDailyBudget: Number(val(f, "maxDailyBudget")), allowAuto: (f.elements.namedItem("allowAuto") as HTMLInputElement).checked, token: val(f, "token") || undefined } }, "Facebook Ads");
                (f.elements.namedItem("token") as HTMLInputElement).value = "";
              }}
            >
              <input name="accountId" defaultValue={v.fbads?.accountId ?? ""} placeholder="Ad account id (digits)" required className={input} />
              <input name="maxDailyBudget" type="number" step="0.01" min="1" defaultValue={v.fbads?.maxDailyBudget ?? ""} placeholder="Max daily budget per campaign (account currency)" required className={input} />
              <input name="token" type="password" autoComplete="off" placeholder={v.fbads?.hasToken ? "Token saved (blank = keep)" : "Access token"} className={input + " sm:col-span-2"} />
              <label className="flex items-start gap-2 text-xs sm:col-span-2">
                <input name="allowAuto" type="checkbox" defaultChecked={v.fbads?.allowAuto ?? false} className="mt-0.5" />
                <span>Let Auto mode approve spend-increasing changes (turning campaigns on, raising budgets, creating campaigns) without asking me. Off = these always wait for my approval, even in Auto mode.</span>
              </label>
              <button className={btn}>Save Facebook Ads</button>
              {v.fbads && <button type="button" onClick={() => save({ fbads: null }, "Facebook Ads removed")} className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-600">Remove</button>}
            </form>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium">Website speed test {v.hasPagespeedKey && <span className="text-emerald-600">● Google PageSpeed on</span>}</h3>
            <p className="mb-2 text-xs text-zinc-500">With a free Google <b>PageSpeed Insights API</b> key (Google Cloud Console → enable the API → create an API key) the team measures a client&apos;s real Performance, SEO and Core Web Vitals and names the weak points. Without it, only the basic website check is used.</p>
            <form
              className="mb-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                void save({ pagespeedKey: val(f, "pagespeedKey") }, "PageSpeed API key");
                (f.elements.namedItem("pagespeedKey") as HTMLInputElement).value = "";
              }}
            >
              <input name="pagespeedKey" type="password" autoComplete="off" required placeholder={v.hasPagespeedKey ? "PageSpeed API key (saved)" : "PageSpeed API key"} aria-label="PageSpeed API key" className={input} />
              <button className={btn}>Save</button>
              {v.hasPagespeedKey && <button type="button" onClick={() => save({ pagespeedKey: null }, "PageSpeed API key removed")} className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-600">Remove</button>}
            </form>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium">Product &amp; price research {v.hasSerpKey && <span className="text-emerald-600">● Amazon/Walmart on</span>} {v.hasCjKey && <span className="text-emerald-600">● CJ supplier on</span>}</h3>
            <p className="mb-2 text-xs text-zinc-500">
              Amazon, Walmart and Alibaba block robots, so prices come through data APIs. <b>SerpApi</b> (serpapi.com, free plan about 250 searches a month) gives Amazon, Walmart and Google Shopping selling prices. <b>CJdropshipping</b> (free account → API key) gives the supplier price you would pay. Alibaba has no connection here: the team can only quote what a web search shows, marked as unverified.
            </p>
            {([
              ["serpKey", "SerpApi key", v.hasSerpKey],
              ["cjKey", "CJdropshipping API key", v.hasCjKey],
            ] as const).map(([field, label, saved]) => (
              <form
                key={field}
                className="mb-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget;
                  void save({ [field]: val(f, field) }, label);
                  (f.elements.namedItem(field) as HTMLInputElement).value = "";
                }}
              >
                <input name={field} type="password" autoComplete="off" required placeholder={saved ? label + " (saved)" : label} aria-label={label} className={input} />
                <button className={btn}>Save</button>
                {saved && <button type="button" onClick={() => save({ [field]: null }, label + " removed")} className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-600">Remove</button>}
              </form>
            ))}
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium">Amazon affiliate {v.amazonTag && <span className="text-emerald-600">● tag {v.amazonTag}</span>}</h3>
            <p className="mb-2 text-xs text-zinc-500">Your Amazon Associates tracking id for amazon.com. The affiliate team adds it to every product link. Also needed: the SerpApi key above, and your shop&apos;s admin login in Website access with affiliate publishing ticked.</p>
            <form
              className="mb-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void save({ amazonTag: val(e.currentTarget, "amazonTag") }, "Amazon tag");
              }}
            >
              <input key={v.amazonTag} name="amazonTag" required defaultValue={v.amazonTag} placeholder="Associate tag, e.g. mystore-20" aria-label="Amazon associate tag" pattern="[A-Za-z0-9][A-Za-z0-9\-]*-[0-9]{2}" className={input} />
              <button className={btn}>Save</button>
              {v.amazonTag && <button type="button" onClick={() => save({ amazonTag: null }, "Amazon tag removed")} className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-600">Remove</button>}
            </form>
          </div>

        </div>
      )}
    </section>
  );
}
