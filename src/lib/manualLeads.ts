import { db } from "./db";
import { ensureTeams, PACKS } from "./autopilot";
import { verifyEmail } from "./prospect";
import { startOrQueue, type CycleStart } from "./startOrQueue";

// Websites the Chairman types in by hand: they become leads, the sales team checks them and writes to them.

export const MANUAL = "manual list";
const MAX_LINES = 20;

const host = (website: string) => {
  try {
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** One business per line: website, optionally followed by an email and a name, in any order. */
export function parseWebsiteList(text: string) {
  const rows: { website: string; host: string; email: string; name: string }[] = [];
  const bad: string[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const words = line.split(/[\s,;|]+/).filter(Boolean);
    const email = words.find((w) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(w)) ?? "";
    const site = words.find((w) => !w.includes("@") && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host(w)) && /\.[a-z]{2,}/i.test(w)) ?? "";
    if (!site) {
      bad.push(line.slice(0, 80));
      continue;
    }
    const h = host(site);
    if (rows.some((r) => r.host === h)) continue;
    const name = words.filter((w) => w !== site && w !== email).join(" ").slice(0, 120);
    rows.push({ website: /^https?:\/\//i.test(site) ? site.slice(0, 300) : `https://${site}`.slice(0, 300), host: h, email: email.toLowerCase(), name });
  }
  return { rows: rows.slice(0, MAX_LINES), bad, extra: Math.max(0, rows.length - MAX_LINES) };
}

export async function addWebsites(projectId: string, text: string) {
  const { rows, bad, extra } = parseWebsiteList(text);
  if (!rows.length) throw new Error("No website found. Write one website per line, for example: example.com");
  const existing = await db.lead.findMany({ where: { projectId } });
  let added = 0;
  const skipped: string[] = [];
  for (const r of rows) {
    const old = existing.find((l) => l.website && host(l.website) === r.host);
    if (old && old.status !== "NEW") {
      skipped.push(`${r.host} (already ${old.status.toLowerCase().replace(/_/g, " ")})`);
      continue;
    }
    // an address the Chairman typed counts as a known one: only the mail server still has to exist
    const mail = r.email ? { email: r.email, emailStatus: (await verifyEmail(r.email, true)).status } : {};
    if (old) await db.lead.update({ where: { id: old.id }, data: { source: MANUAL, ...mail } });
    else await db.lead.create({ data: { projectId, name: r.name || r.host, website: r.website, source: MANUAL, ...mail } });
    added++;
  }
  return { added, skipped, bad, extra };
}

export async function startWebsiteList(projectId: string): Promise<CycleStart> {
  const sales = PACKS.find((p) => p.id === "client-hunting")!;
  await ensureTeams(projectId, sales.teams);
  // every hand-added lead still waiting, so a second batch never replaces a queued first one
  const leads = await db.lead.findMany({ where: { projectId, source: MANUAL, status: "NEW" }, orderBy: { createdAt: "desc" }, take: 30 });
  if (!leads.length) throw new Error("No new website is waiting");
  const list = leads.map((l) => `- leadId ${l.id} | ${l.name} | ${l.website}${l.email ? ` | email given by the Chairman: ${l.email} [${l.emailStatus}]` : ""}`).join("\n");
  const brief =
    "MANUAL WEBSITE LIST. The Chairman picked these businesses. Work ONLY on them; do not search for other leads. CEO delegates only to the sales team. " +
    "For each one: 1) check_website and open_url, find the real weak points (broken, slow, not mobile friendly, no HTTPS, SEO basics, outdated design). Never invent a problem. " +
    "2) Save them on the lead with save_lead, using exactly the website written below, in opportunity and notes. " +
    "3) If no email was given, find_contacts then verify_email. Use only an address published on the business's own site, and skip a business whose site says it does not want unsolicited email. " +
    "4) Write one short personal email per business about its real weak points and our matching service, and send it with send_email (with the leadId). Only verified or risky addresses can be sent. " +
    "If a site is healthy, has no usable email, or sending is refused (outside sending hours, daily limit, rejected), save the draft to outreach/manual-list.md and say why. " +
    "5) Report per business: weak points, email sent or why not.\n\n" +
    list;
  return startOrQueue(projectId, "website list", `Check ${leads.length} website${leads.length > 1 ? "s" : ""} I added`, brief, true);
}
