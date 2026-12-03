import crypto from "node:crypto";
import nodemailer, { type SendMailOptions } from "nodemailer";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { db } from "./db";
import { getSecrets, type Secrets } from "./secrets";
import { cleanEmail, preSendCheck } from "./prospect";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STOP_RE = /\b(unsubscribe|stop|remove me|do not contact|don't contact|not interested)\b/i;

export async function sentToday(projectId: string) {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  return db.emailLog.count({ where: { projectId, direction: "OUT", createdAt: { gte: since } } });
}

/** Hour of day (0-23) in a timezone. */
function hourIn(tz: string) {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date()));
  } catch {
    return new Date().getUTCHours();
  }
}

const MIN_GAP_HOURS = 72;
const MAX_TOUCHES = 3;
const MAX_REPLIES_A_DAY = 5; // to one lead: stops two auto-responders talking to each other
const FREE_MAIL = /@(gmail|outlook|hotmail|yahoo|live|icloud|proton(mail)?)\./i;

/**
 * Sends one outreach email. Enforces: the lead exists and is owned by ONE agent, address verified,
 * touch limits and spacing, sending hours if asked for and daily cap (cold mail only: an answer to a client never waits),
 * pre-send quality check, identity footer + opt-out line.
 */
export async function sendOutreach(projectId: string, agentName: string, to: string, subject: string, body: string, leadId?: string) {
  const secrets = await getSecrets(projectId);
  const cfg = secrets.email;
  if (!cfg) throw new Error("Email is not configured for this project");
  to = cleanEmail(to);
  if (!EMAIL_RE.test(to)) throw new Error("Invalid recipient address");

  const lead = leadId ? await db.lead.findFirst({ where: { id: leadId, projectId } }) : await db.lead.findFirst({ where: { projectId, email: to } });
  if (!lead) throw new Error("Save this business with save_lead (with its email) first; every recipient must be a tracked lead");
  if (lead.status === "DO_NOT_CONTACT") throw new Error("This lead asked not to be contacted");
  if (lead.ownerAgent && lead.ownerAgent !== agentName) throw new Error(`This lead is owned by ${lead.ownerAgent}. Only the owner may email or reply to it; hand over via your manager if needed.`);
  if (lead.email && cleanEmail(lead.email) !== to) throw new Error(`The lead's saved email is ${lead.email}; update_lead first if it changed`);
  if (["invalid", "guess", "unchecked"].includes(lead.emailStatus)) throw new Error(`Email status is "${lead.emailStatus}". Run verify_email and save the result; only verified or risky addresses are sent to.`);

  const prior = await db.emailLog.findMany({ where: { projectId, leadId: lead.id, direction: "OUT" }, orderBy: { createdAt: "desc" } });
  const replied = ["REPLIED", "MEETING", "WON"].includes(lead.status);
  if (!replied) {
    if (prior.length >= MAX_TOUCHES) throw new Error(`Already sent ${prior.length} emails to this lead (max ${MAX_TOUCHES}). Stop contacting them.`);
    const hours = prior[0] ? (Date.now() - prior[0].createdAt.getTime()) / 3_600_000 : Infinity;
    if (hours < MIN_GAP_HOURS) throw new Error(`Last email to this lead was ${Math.floor(hours)}h ago; wait at least ${MIN_GAP_HOURS}h between follow-ups`);
    if (secrets.officeOnly) {
      const start = cfg.officeStart ?? 9;
      const end = cfg.officeEnd ?? 17;
      const tz = cfg.timezone || "UTC";
      const h = hourIn(tz);
      if (h < start || h >= end) throw new Error(`Outside sending hours (${start}:00-${end}:00 ${tz}, now ${h}:00). Try again in the next cycle.`);
    }
    const cap = cfg.dailyCap || 20;
    if ((await sentToday(projectId)) >= cap) throw new Error(`Daily email cap reached (${cap}/24h). Try again later.`);
  } else if (prior.filter((m) => Date.now() - m.createdAt.getTime() < 86_400_000).length >= MAX_REPLIES_A_DAY) {
    throw new Error(`Already ${MAX_REPLIES_A_DAY} emails to this lead in 24h. Leave the rest for the Chairman.`);
  }

  const senderDomain = cfg.fromEmail.split("@")[1]?.toLowerCase() ?? "";
  const problems = preSendCheck(subject, body, senderDomain);
  if (problems.length) throw new Error(`Pre-send check failed - fix and retry: ${problems.join("; ")}`);

  const text = `${body.trim()}\n\n--\n${cfg.signature}\n\nIf you'd rather not hear from us, just reply "STOP" and we won't contact you again.`;
  const transport = nodemailer.createTransport({
    host: cfg.smtp.host,
    port: cfg.smtp.port,
    secure: cfg.smtp.port === 465,
    auth: { user: cfg.smtp.user, pass: cfg.smtp.pass },
  });
  const message = {
    messageId: `<${crypto.randomUUID()}@${senderDomain || "localhost"}>`,
    date: new Date(),
    from: `"${cfg.fromName.replace(/"/g, "")}" <${cfg.fromEmail}>`,
    to,
    subject: subject.slice(0, 200),
    text,
    headers: { "List-Unsubscribe": `<mailto:${cfg.fromEmail}?subject=STOP>` },
  };
  await transport.sendMail(message);
  // the mail is out: failing to file a copy must not look like a failed send (it would be sent again)
  await keepSentCopy(cfg, message).catch((e) => console.error("could not save a copy to the Sent folder:", e instanceof Error ? e.message : e));
  await db.emailLog.create({ data: { projectId, leadId: lead.id, direction: "OUT", agentName, address: to, subject, body: text } });
  await db.lead.update({ where: { id: lead.id }, data: { ownerAgent: lead.ownerAgent || agentName, ...(lead.status === "NEW" ? { status: "CONTACTED" } : {}) } });
  return `Email sent to ${to} (lead owner: ${lead.ownerAgent || agentName})`;
}

/** Sending over SMTP leaves nothing in the mailbox, so the same message is filed in its Sent folder. */
async function keepSentCopy(cfg: NonNullable<Secrets["email"]>, message: SendMailOptions) {
  // Gmail and Microsoft file a copy by themselves
  if (!cfg.imap || /gmail|google|office365|outlook/i.test(cfg.smtp.host)) return;
  const built = (await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail(message)) as unknown as { message: Buffer };
  const client = new ImapFlow({ host: cfg.imap.host, port: cfg.imap.port, secure: cfg.imap.port === 993, auth: { user: cfg.imap.user, pass: cfg.imap.pass }, logger: false, connectionTimeout: 15_000, socketTimeout: 30_000 });
  client.on("error", () => {});
  try {
    await client.connect();
    const boxes = await client.list();
    const sent = boxes.find((b) => b.specialUse === "\\Sent") ?? boxes.find((b) => /(^|[./])sent( items| messages)?$/i.test(b.path));
    if (!sent) throw new Error("no Sent folder found");
    await client.append(sent.path, built.message, ["\\Seen"]);
  } finally {
    await client.logout().catch(() => {});
  }
}

/** Looks at the unread mail without opening or marking any of it. null = could not tell. */
async function peekInbox<T>(projectId: string, look: (client: ImapFlow, unread: number[]) => Promise<T>) {
  const cfg = (await getSecrets(projectId)).email;
  if (!cfg?.imap) return null;
  const client = new ImapFlow({ host: cfg.imap.host, port: cfg.imap.port, secure: cfg.imap.port === 993, auth: { user: cfg.imap.user, pass: cfg.imap.pass }, logger: false, connectionTimeout: 15_000, socketTimeout: 30_000 });
  client.on("error", () => {});
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      return await look(client, (await client.search({ seen: false }, { uid: true })) || []);
    } finally {
      lock.release();
    }
  } catch {
    return null;
  } finally {
    await client.logout().catch(() => {});
  }
}

export const hasNewMail = (projectId: string) => peekInbox(projectId, async (_client, unread) => unread.length > 0);

/** The newest unread mail from a business we have written to (same address or same company domain). 0 = none. */
export async function newClientMail(projectId: string) {
  const leads = await db.lead.findMany({ where: { projectId, status: { not: "DO_NOT_CONTACT" }, emails: { some: { direction: "OUT" } } }, select: { email: true } });
  const known = new Set(leads.map((l) => l.email.toLowerCase()).filter(Boolean));
  if (!known.size) return 0;
  const domains = new Set([...known].filter((e) => !FREE_MAIL.test(e)).map((e) => e.slice(e.indexOf("@"))));
  const newest = await peekInbox(projectId, async (client, unread) => {
    if (!unread.length) return 0;
    let found = 0;
    for (const m of await client.fetchAll(unread.slice(-30).join(","), { envelope: true }, { uid: true })) {
      const from = (m.envelope?.from?.[0]?.address ?? "").toLowerCase();
      if (from && (known.has(from) || domains.has(from.slice(from.indexOf("@"))))) found = Math.max(found, m.uid);
    }
    return found;
  });
  return newest ?? 0;
}

/** Reads unseen mail, logs it, links it to leads and honours STOP requests. */
export async function readInbox(projectId: string) {
  const cfg = (await getSecrets(projectId)).email;
  if (!cfg?.imap) throw new Error("Inbox (IMAP) is not configured for this project");
  const client = new ImapFlow({
    host: cfg.imap.host,
    port: cfg.imap.port,
    secure: cfg.imap.port === 993,
    auth: { user: cfg.imap.user, pass: cfg.imap.pass },
    logger: false,
  });
  const out: { from: string; subject: string; body: string; leadId: string | null; stop: boolean; auto: boolean; owner: string }[] = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const uids = ((await client.search({ seen: false }, { uid: true })) || []).slice(-10);
      for (const uid of uids) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        const mail = await simpleParser(msg.source);
        const from = (mail.from?.value?.[0]?.address ?? "").toLowerCase();
        const body = (mail.text ?? "").split(/\n>|\nOn .* wrote:/)[0].trim().slice(0, 4000);
        const lead = from ? await db.lead.findFirst({ where: { projectId, email: from } }) : null;
        const subj = mail.subject ?? "";
        const autoHdr = String(mail.headers.get("auto-submitted") ?? "");
        const auto = (autoHdr && autoHdr !== "no") || !!mail.headers.get("x-autoreply") || /auto[_-]?reply|bulk|junk/i.test(String(mail.headers.get("precedence") ?? "")) || /^(automatic reply|auto[- ]?reply|out of office|undeliverable|delivery status)/i.test(subj) || /^(mailer-daemon|postmaster)@/.test(from);
        const stop = !auto && STOP_RE.test(body.slice(0, 400));
        await db.emailLog.create({ data: { projectId, leadId: lead?.id ?? null, direction: "IN", address: from, subject: mail.subject ?? "", body } });
        if (lead && !auto) await db.lead.update({ where: { id: lead.id }, data: { status: stop ? "DO_NOT_CONTACT" : ["MEETING", "WON"].includes(lead.status) ? lead.status : "REPLIED" } });
        await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
        out.push({ from, subject: subj, body, leadId: lead?.id ?? null, stop, auto, owner: lead?.ownerAgent ?? "" });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return out;
}
