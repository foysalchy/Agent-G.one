import crypto from "node:crypto";
import nodemailer, { type SendMailOptions } from "nodemailer";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { db } from "./db";
import { getSecrets, type Secrets } from "./secrets";
import { cleanEmail, preSendCheck } from "./prospect";
import { unapprovedPrices } from "./price";
import { getCompany } from "./company";
import { outsideTarget } from "./targets";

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

// "Best regards," alone, or with the name on the same line
const CLOSING = /^((best|kind|warm) regards|regards|sincerely|best)(\s*,\s*[^.?!]{0,60})?[,.!]?$|^(best wishes|yours (sincerely|truly|faithfully)|sincerely yours|many thanks|thanks( again| so much| a lot)?|thank you|cheers|respectfully|talk soon)\s*[,.!]?$/i;
const shortLines = (lines: string[]) => lines.every((l) => l.trim().length <= 90 && !/\?$|^p\.?s\b/i.test(l.trim()));

/** Cuts a closing the writer added (regards, name, title, contacts): the company signature follows anyway. */
export function stripSignOff(body: string, signature: string, persona?: string) {
  let lines = body.replace(/\r/g, "").trim().split("\n");
  for (let i = lines.length - 1; i >= Math.max(1, lines.length - 12); i--) {
    if (CLOSING.test(lines[i].trim()) && shortLines(lines.slice(i + 1))) {
      lines = lines.slice(0, i);
      break;
    }
  }
  const own = new Set(signature.split("\n").map((l) => l.trim().toLowerCase()).filter(Boolean));
  const drop = () => {
    while (lines.length > 1 && (!lines.at(-1)!.trim() || /^[-–—_]{1,3}$/.test(lines.at(-1)!.trim()) || own.has(lines.at(-1)!.trim().toLowerCase()))) lines.pop();
  };
  drop();
  // a name block without a closing word
  const name = persona?.trim().toLowerCase();
  if (name) {
    const start = lines.findLastIndex((l) => !l.trim()) + 1;
    const first = (lines[start] ?? "").trim().replace(/^[-–—]\s*/, "").toLowerCase();
    if (start > 0 && (first === name || first.startsWith(name + ",") || first.startsWith(name + " |")) && shortLines(lines.slice(start))) lines = lines.slice(0, start);
    drop();
  }
  return lines.join("\n").trim();
}

/**
 * Sends one outreach email. Enforces: the lead exists and is owned by ONE agent, address verified,
 * touch limits and spacing, sending hours if asked for and daily cap (cold mail only: an answer to a client never waits),
 * pre-send quality check, identity footer + opt-out line.
 */
export async function sendOutreach(projectId: string, agentName: string, to: string, subject: string, body: string, leadId?: string, persona?: string) {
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

  // the only signature on a mail is the one the Chairman wrote
  body = stripSignOff(body, cfg.signature, persona);
  if (!replied && lead.source !== "manual list" && lead.opportunity !== "backlink") {
    const why = outsideTarget(secrets.targets, lead);
    if (why) throw new Error(`Not sent: ${why}. Leave this lead alone.`);
  }

  // an answer belongs in the client's own thread
  const incoming = await db.emailLog.findFirst({ where: { projectId, direction: "IN", address: to }, orderBy: { createdAt: "desc" } });
  if (incoming) subject = subject.replace(/^\s*(re\s*:\s*)+/i, "");

  const senderDomain = cfg.fromEmail.split("@")[1]?.toLowerCase() ?? "";
  const prices = await unapprovedPrices(projectId, lead.id, `${subject}\n${body}`);
  if (prices.length) throw new Error(`Not sent: never write a price to a client (${prices.slice(0, 3).join(", ")}). Remove it. If the client asked what it costs, call price_request; the Chairman names the price.`);
  const problems = preSendCheck(subject, body, senderDomain, (await getCompany(projectId)).promise);
  if (problems.length) throw new Error(`Pre-send check failed - fix and retry: ${problems.join("; ")}`);

  const text = `${body.trim()}\n\n--\n${cfg.signature}\n\nIf you'd rather not hear from us, just reply "STOP" and we won't contact you again.`;
  const transport = nodemailer.createTransport({
    host: cfg.smtp.host,
    port: cfg.smtp.port,
    secure: cfg.smtp.port === 465,
    auth: { user: cfg.smtp.user, pass: cfg.smtp.pass },
  });
  if (incoming) subject = `Re: ${(incoming.subject || subject).replace(/^\s*(re\s*:\s*)+/i, "")}`;
  const thread = incoming?.messageId.startsWith("<") ? { inReplyTo: incoming.messageId, references: [incoming.messageId] } : {};
  const message = {
    ...thread,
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

const LOOK_BACK_MS = 3 * 86_400_000;
const shared = globalThis as unknown as { inboxChecks?: Map<string, { at: Date; error: string }> };
const checks = (shared.inboxChecks ??= new Map());

/** When the inbox was last looked at, and what went wrong if it could not be read. */
export const inboxCheck = (projectId: string) => checks.get(projectId) ?? null;

function mailbox(imap: NonNullable<NonNullable<Secrets["email"]>["imap"]>) {
  const client = new ImapFlow({ host: imap.host, port: imap.port, secure: imap.port === 993, auth: { user: imap.user, pass: imap.pass }, logger: false, connectionTimeout: 15_000, socketTimeout: 30_000 });
  client.on("error", () => {});
  return client;
}

type Waiting = { folder: string; uid: number; id: string; client: boolean; at: number };

/**
 * Mail not handled yet, without opening or marking any of it: everything unread, plus mail of the last days
 * from a business we have written to, even if somebody has read it already (unless it was answered by hand).
 */
async function waitingMail(client: ImapFlow, projectId: string, own: string) {
  const leads = await db.lead.findMany({ where: { projectId, status: { not: "DO_NOT_CONTACT" }, emails: { some: { direction: "OUT" } } }, select: { email: true, emails: { where: { direction: "OUT" }, orderBy: { createdAt: "asc" }, take: 1, select: { createdAt: true } } } });
  // when we first wrote to an address or a company domain
  const addresses = new Map<string, number>();
  const domains = new Map<string, number>();
  for (const l of leads) {
    const email = l.email.toLowerCase();
    const first = l.emails[0]?.createdAt.getTime();
    if (!email || !first) continue;
    addresses.set(email, Math.min(first, addresses.get(email) ?? first));
    const domain = email.slice(email.indexOf("@"));
    if (!FREE_MAIL.test(email)) domains.set(domain, Math.min(first, domains.get(domain) ?? first));
  }
  const logged = await db.emailLog.findMany({ where: { projectId, direction: "IN", createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, select: { messageId: true, address: true, subject: true, createdAt: true } });
  const ids = new Set(logged.map((m) => m.messageId).filter(Boolean));

  const junk = (await client.list()).find((b) => b.specialUse === "\\Junk" || /(^|[./])(spam|junk)$/i.test(b.path));
  const found: Waiting[] = [];
  for (const folder of ["INBOX", ...(junk ? [junk.path] : [])]) {
    const inbox = folder === "INBOX";
    const lock = await client.getMailboxLock(folder);
    try {
      const unread = inbox ? ((await client.search({ seen: false }, { uid: true })) || []).slice(-30) : [];
      const recent = addresses.size ? ((await client.search({ since: new Date(Date.now() - LOOK_BACK_MS) }, { uid: true })) || []).slice(-300) : [];
      const uids = [...new Set([...unread, ...recent])];
      if (!uids.length) continue;
      for (const m of await client.fetchAll(uids.join(","), { envelope: true, flags: true, internalDate: true }, { uid: true })) {
        const from = (m.envelope?.from?.[0]?.address ?? "").toLowerCase();
        const at = new Date(m.internalDate ?? m.envelope?.date ?? Date.now()).getTime();
        // in the spam folder only the very address we wrote to counts
        const wrote = addresses.get(from) ?? (inbox ? domains.get(from.slice(from.indexOf("@"))) : undefined);
        const isClient = from !== own && wrote !== undefined && at >= wrote - 60_000 && at >= Date.now() - LOOK_BACK_MS - 86_400_000 && !m.flags?.has("\\Answered");
        if (!isClient && !unread.includes(m.uid)) continue;
        const id = m.envelope?.messageId || `${folder}:${m.uid}:${at}`;
        // rows from before message ids were kept are matched by sender and subject
        if (ids.has(id) || logged.some((l) => !l.messageId && l.address === from && l.subject === (m.envelope?.subject ?? "") && l.createdAt.getTime() >= at - 60_000)) continue;
        found.push({ folder, uid: m.uid, id, client: isClient, at });
      }
    } finally {
      lock.release();
    }
  }
  return found.sort((a, b) => b.at - a.at);
}

/** Looks for waiting mail. null = could not tell. */
async function peekInbox(projectId: string) {
  const cfg = (await getSecrets(projectId)).email;
  if (!cfg?.imap) return null;
  const client = mailbox(cfg.imap);
  try {
    await client.connect();
    const found = await waitingMail(client, projectId, cfg.fromEmail.toLowerCase());
    checks.set(projectId, { at: new Date(), error: "" });
    return found;
  } catch (e) {
    const error = (e instanceof Error ? ((e as Error & { responseText?: string }).responseText ?? e.message) : String(e)).slice(0, 200);
    console.error("inbox check failed:", error);
    checks.set(projectId, { at: new Date(), error });
    return null;
  } finally {
    await client.logout().catch(() => {});
  }
}

export const hasNewMail = async (projectId: string) => {
  const found = await peekInbox(projectId);
  return found && found.length > 0;
};

/** Id of the newest unhandled mail from a business we have written to. "" = none. */
export async function newClientMail(projectId: string) {
  return (await peekInbox(projectId))?.find((m) => m.client)?.id ?? "";
}

/** Reads the waiting mail, logs it, links it to leads and honours STOP requests. */
export async function readInbox(projectId: string) {
  const cfg = (await getSecrets(projectId)).email;
  if (!cfg?.imap) throw new Error("Inbox (IMAP) is not configured for this project");
  const client = mailbox(cfg.imap);
  const out: { from: string; subject: string; body: string; leadId: string | null; stop: boolean; auto: boolean; owner: string }[] = [];
  await client.connect();
  try {
    const found = await waitingMail(client, projectId, cfg.fromEmail.toLowerCase());
    // clients first, ten at a time, told in the order they arrived
    const batch = [...found.filter((m) => m.client), ...found.filter((m) => !m.client)].slice(0, 10).sort((a, b) => a.at - b.at);
    for (const item of batch) {
      const lock = await client.getMailboxLock(item.folder);
      try {
        const msg = await client.fetchOne(String(item.uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        const mail = await simpleParser(msg.source);
        const from = (mail.from?.value?.[0]?.address ?? "").toLowerCase();
        const body = (mail.text ?? "").split(/\n>|\nOn .* wrote:/)[0].trim().slice(0, 4000);
        const lead = from ? await db.lead.findFirst({ where: { projectId, email: from } }) : null;
        const subj = mail.subject ?? "";
        const autoHdr = String(mail.headers.get("auto-submitted") ?? "");
        const auto = (autoHdr && autoHdr !== "no") || !!mail.headers.get("x-autoreply") || /auto[_-]?reply|bulk|junk/i.test(String(mail.headers.get("precedence") ?? "")) || /^(automatic reply|auto[- ]?reply|out of office|undeliverable|delivery status)/i.test(subj) || /^(mailer-daemon|postmaster)@/.test(from);
        const stop = !auto && STOP_RE.test(body.slice(0, 400));
        await db.emailLog.create({ data: { projectId, leadId: lead?.id ?? null, direction: "IN", address: from, subject: subj, body, messageId: item.id } });
        if (lead && !auto) await db.lead.update({ where: { id: lead.id }, data: { status: stop ? "DO_NOT_CONTACT" : ["MEETING", "WON"].includes(lead.status) ? lead.status : "REPLIED" } });
        await client.messageFlagsAdd(String(item.uid), ["\\Seen"], { uid: true });
        out.push({ from, subject: subj, body, leadId: lead?.id ?? null, stop, auto, owner: lead?.ownerAgent ?? "" });
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return out;
}
