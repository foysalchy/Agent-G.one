import { outsideTarget } from "./targets";
import { db } from "./db";
import { getSecrets, type Secrets } from "./secrets";
import { cleanEmail, findContacts, verifyEmail } from "./prospect";
import { HUNT_JOB, MAIL_JOB, REPLY_JOB } from "./dayPlan";
import fs from "node:fs/promises";
import path from "node:path";

// The sales flow: a lead is saved -> its email is checked at once (no AI) -> when the finding run ends,
// the mail team starts by itself. It only hands work to jobs the Chairman has already switched on.

export const FLOW_MARK = "AUTO HANDOFF";
export const QUEUE = "Once: auto handoff";
const BATCH = 10; // most new leads handed over at once
const SENDABLE = ["verified", "risky"];
const FREE_MAIL = /@(gmail|outlook|hotmail|yahoo|live|icloud|proton(mail)?)\./i;
export { HUNT_JOB, MAIL_JOB, REPLY_JOB };

/** Is there client work for the delivery job? A folder with a brief and no handover, or a won client nobody was told about. */
export async function clientWorkWaiting(projectId: string) {
  const root = path.join(process.cwd(), "workspace", projectId, "clients");
  const has = (p: string) => fs.access(p).then(() => true, () => false);
  for (const d of await fs.readdir(root).catch(() => [] as string[])) {
    if ((await has(path.join(root, d, "brief.md"))) && !(await has(path.join(root, d, "handover.md")))) return true;
  }
  const won = await db.lead.findMany({ where: { projectId, status: "WON" }, select: { id: true, name: true } });
  if (!won.length) return false;
  const tasks = await db.humanTask.findMany({ where: { projectId }, select: { leadId: true, title: true } });
  return won.some((l) => !tasks.some((t) => t.leadId === l.id || t.title.includes(l.name)));
}

/** True when the mail job has no time of its own: it starts only after lead hunting hands over. */
export async function runsByFlow(s: { projectId: string; name: string }) {
  if (!MAIL_JOB.test(s.name) || (await getSecrets(s.projectId)).flowOff) return false;
  const jobs = await db.schedule.findMany({ where: { projectId: s.projectId, enabled: true }, select: { name: true } });
  return jobs.some((j) => HUNT_JOB.test(j.name));
}

/** Leads written to before who have not answered and may get a follow-up now (3 mails at most, 72 hours apart). */
export async function followUpsDue(projectId: string) {
  const leads = await db.lead.findMany({ where: { projectId, status: "CONTACTED" }, include: { emails: { where: { direction: "OUT" }, orderBy: { createdAt: "desc" } } } });
  return leads.filter((l) => l.emails.length > 0 && l.emails.length < 3 && Date.now() - l.emails[0].createdAt.getTime() >= 72 * 3_600_000);
}

const hostOf = (site: string) => {
  try {
    return new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** Looks for the business's published address and checks it. Never makes one up. Returns a short note. */
export async function checkLead(leadId: string) {
  const lead = await db.lead.findUnique({ where: { id: leadId } });
  if (!lead || lead.status !== "NEW" || SENDABLE.includes(lead.emailStatus) || lead.emailStatus === "invalid") return "";
  const host = lead.website ? hostOf(lead.website) : "";
  const published = host ? (await findContacts(lead.website)).emails : [];
  const saved = cleanEmail(lead.email);
  // an address the site itself shows beats a saved one that it does not show (usually a guess)
  const shown = published.find((e) => e.endsWith(`@${host}`) || e.endsWith(`.${host}`)) || published.find((e) => FREE_MAIL.test(e));
  const keep = saved && (published.includes(saved) || lead.source === "manual list");
  const email = keep ? saved : shown || saved;
  if (!email) return host ? "no email is published on its website" : "no website or email";
  const v = await verifyEmail(email, published.includes(email) || (lead.source === "manual list" && !!saved));
  await db.lead.update({ where: { id: lead.id }, data: { email: email.toLowerCase(), emailStatus: v.status } });
  return `email ${email.toLowerCase()} checked: ${v.status}`;
}

/** Leads that could be written to right now and never were. */
export async function waitingLeads(projectId: string) {
  const [leads, { targets }] = await Promise.all([
    db.lead.findMany({ where: { projectId, status: "NEW", emailStatus: { in: SENDABLE }, opportunity: { not: "backlink" }, emails: { none: { direction: "OUT" } } }, orderBy: { createdAt: "desc" }, take: 300 }),
    getSecrets(projectId),
  ]);
  // leads from places no longer wanted stay saved but are not written to
  return leads.filter((l) => l.source === "manual list" || !outsideTarget(targets, l)).slice(0, 50);
}

function hourIn(tz: string, at: Date) {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(at));
  } catch {
    return at.getUTCHours();
  }
}

/** The first moment from `from` that falls inside the sending hours. */
export function nextSendTime(email: NonNullable<Secrets["email"]>, from: Date) {
  const start = email.officeStart ?? 9;
  const end = email.officeEnd ?? 17;
  for (let i = 0; i <= 96 * 4; i++) {
    const at = new Date(from.getTime() + i * 15 * 60_000);
    const h = hourIn(email.timezone || "UTC", at);
    if (h >= start && h < end) return at;
  }
  return from;
}

/** When the daily limit has room for `want` more mails (it counts the last 24 hours). */
export async function roomAt(projectId: string, cap: number, want: number) {
  const sent = await db.emailLog.findMany({ where: { projectId, direction: "OUT", createdAt: { gte: new Date(Date.now() - 86_400_000) } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  const over = sent.length + Math.min(want, cap) - cap;
  return { left: cap - sent.length, at: over <= 0 ? new Date() : new Date(sent[over - 1].createdAt.getTime() + 86_400_000 + 60_000) };
}

/** A queued hand-over that no longer has a reason to wait starts at the next tick. */
export async function releaseQueued() {
  // 10 minute waits for a busy team are left alone
  const queued = await db.schedule.findMany({ where: { enabled: true, name: QUEUE, nextRunAt: { gt: new Date(Date.now() + 11 * 60_000) } } });
  for (const q of queued) {
    const s = await getSecrets(q.projectId);
    if (s.officeOnly || !s.email) continue;
    const { at } = await roomAt(q.projectId, s.email.dailyCap || 20, q.goal.match(/^- leadId /gm)?.length || 1);
    if (at.getTime() <= Date.now()) await db.schedule.update({ where: { id: q.id }, data: { nextRunAt: new Date() } });
  }
}

type Start = (projectId: string, goal: string, brief?: string, source?: "SCHEDULE") => Promise<{ id: string }>;

/** Called when a run finished well: passes freshly found, checked leads straight to the mail team. */
export async function flowAfterRun(projectId: string, runId: string, brief: string, start: Start, say: (note: string) => Promise<void>) {
  // the hand-added list already writes its own mails
  if (brief.startsWith("MANUAL WEBSITE LIST")) return;
  const run = await db.run.findUnique({ where: { id: runId } });
  if (!run) return;
  if (brief.includes(FLOW_MARK)) {
    // a mail round ended: the next batch follows. One that sent nothing ends the chain (no endless retries).
    if (await db.emailLog.count({ where: { projectId, direction: "OUT", createdAt: { gte: run.createdAt } } })) await handOver(projectId, { fresh: [], hunted: false, rest: true }, start, say);
    return;
  }
  const fresh = await db.lead.findMany({ where: { projectId, status: "NEW", createdAt: { gte: run.createdAt }, opportunity: { not: "backlink" } } });
  const jobs = await db.schedule.findMany({ where: { projectId, enabled: true } });
  // a hunting run always passes on what is waiting, even on a day it found nothing new
  const hunted = jobs.some((s) => HUNT_JOB.test(s.name) && s.goal === run.goal);
  if (!fresh.length && !hunted) return;
  for (const l of fresh) await checkLead(l.id).catch(() => {});
  await handOver(projectId, { fresh, hunted, rest: false }, start, say);
}

/** Gives the leads that are ready to the mail team: now if possible, otherwise queued. */
export async function handOver(projectId: string, { fresh, hunted, rest }: { fresh: { id: string }[]; hunted: boolean; rest: boolean }, start: Start, say: (note: string) => Promise<void>) {
  const jobs = await db.schedule.findMany({ where: { projectId, enabled: true } });
  const secrets = await getSecrets(projectId);
  if (secrets.flowOff) return;
  const waiting = await waitingLeads(projectId);
  const due = hunted ? await followUpsDue(projectId) : [];
  const ids = new Set(fresh.map((l) => l.id));
  const all = hunted || rest;
  if (rest && !waiting.length) return;
  if (!due.length && !(all ? waiting.length : waiting.filter((l) => ids.has(l.id)).length))
    return say(`Auto handoff: nothing to mail (${fresh.length} new lead(s), none with an email published on its website; no follow-up due).`);
  const ready = waiting.length + due.length;
  const job = jobs.find((s) => MAIL_JOB.test(s.name));
  if (!job) return say(`Auto handoff: ${ready} lead(s) are ready, but the proposals job is off. Turn it on in Settings > Automation.`);
  const mail = secrets.email;
  if (!mail?.smtp?.pass) return say(`Auto handoff: ${ready} lead(s) are ready, but email sending is not set up (Settings > Connections).`);
  if (job.dailyTokenCap > 0) {
    const used = await db.run.aggregate({ where: { projectId, createdAt: { gte: new Date(Date.now() - 86_400_000) } }, _sum: { tokensIn: true, tokensOut: true } });
    if ((used._sum.tokensIn ?? 0) + (used._sum.tokensOut ?? 0) >= job.dailyTokenCap) return say("Auto handoff: waiting, today's token budget is used up.");
  }

  const cap = mail.dailyCap || 20;
  const want = Math.min(BATCH, cap, waiting.length + due.length);
  const room = await roomAt(projectId, cap, want);
  const now = new Date();
  // yesterday's mails leave the 24 hour window within minutes: wait for them. A long wait is not worth it if some can go now.
  const soon = room.at.getTime() - now.getTime() <= 2 * 3_600_000;
  const free = soon || room.left <= 0 ? room.at : now;
  const when = secrets.officeOnly ? nextSendTime(mail, free) : free;
  const batch = waiting.slice(0, Math.min(BATCH, cap, soon || room.left <= 0 ? cap : room.left));
  const text =
    `${FLOW_MARK}: new leads were just collected and their email addresses checked. Do the next step now.\n${job.goal}\n` +
    (batch.length ? "Write to these leads first. Their email is already checked, so do not search for or verify it again. Skip any that is no longer NEW.\n" + batch.map((l) => `- leadId ${l.id} | ${l.name} | ${l.email} [${l.emailStatus}] | ${l.opportunity.slice(0, 200)}`).join("\n") : "There is no new lead to write to.") +
    (due.length ? `\nThen send a short follow-up to these (no answer for 3 days or more):\n${due.slice(0, 10).map((l) => `- leadId ${l.id} | ${l.name} | ${l.email}`).join("\n")}` : "");

  await db.schedule.deleteMany({ where: { projectId, name: QUEUE } });
  const busy = await db.run.findFirst({ where: { projectId, status: "RUNNING" } });
  if (!busy && when.getTime() <= now.getTime()) {
    const next = await start(projectId, `Auto handoff: write to ${batch.length} new lead(s)${due.length ? `, ${due.length} follow-up(s)` : ""}`, text, "SCHEDULE");
    return say(`Auto handoff: ${batch.length} checked lead(s) and ${due.length} follow-up(s) passed to the mail team (new run ${next.id}).`);
  }
  await db.schedule.create({ data: { projectId, name: QUEUE, goal: text, intervalMinutes: 10, dailyTokenCap: 0, nextRunAt: new Date(Math.max(when.getTime(), now.getTime() + 60_000)) } });
  return say(`Auto handoff: ${batch.length} checked lead(s) are queued; the mail team starts ${when.getTime() > now.getTime() ? `when sending is possible (${when.toISOString().slice(0, 16).replace("T", " ")} UTC)` : "as soon as the current run ends"}.`);
}
