import crypto from "node:crypto";
import { db } from "./db";

export type AccessType = "wordpress" | "login" | "ftp" | "sftp" | "gsc" | "other";

/** One credential the team may use on the client's website/hosting. The secret never leaves the server. */
export interface AccessEntry {
  id: string;
  label: string;
  type: AccessType;
  url: string; // site root (wordpress/login), host (ftp/sftp), or property for gsc
  username: string;
  secret: string; // password / application password / service-account JSON
  port?: number;
  loginUrl?: string; // login: where the login form is
  siteUrl?: string; // gsc: property, e.g. sc-domain:example.com
  rootDir?: string; // ftp/sftp: folder agents are confined to
  notes: string; // what the team may/may not touch
  affiliate?: boolean; // login/wordpress: the affiliate team may publish checked pages here without asking
  teamId?: string; // agent id of the team head allowed to use it (with everyone under them). Empty = whole project
}

export interface Secrets {
  targets?: { country: string; cities: string }[]; // where new clients are wanted
  nonStop?: boolean; // true = no fixed daily time: the sales work goes round 24/7, within the budgets
  officeOnly?: boolean; // true = cold mail only inside the sending hours; otherwise it goes as soon as it is ready
  flowOff?: boolean; // true = do not start the mail team automatically after leads are found
  access?: AccessEntry[];
  github?: { repo: string; branch: string; token: string };
  email?: {
    fromName: string;
    fromEmail: string;
    signature: string; // real sender identity + postal address, appended to every outreach mail
    dailyCap: number;
    officeStart?: number; // sending window (local hour), cold mail only
    officeEnd?: number;
    timezone?: string;
    smtp: { host: string; port: number; user: string; pass: string };
    imap?: { host: string; port: number; user: string; pass: string };
  };
  amazonTag?: string; // Amazon Associates tracking id, e.g. mystore-20
  affiliatePerDay?: number; // new affiliate product pages in 24 hours
  serpKey?: string; // SerpApi: Amazon / Walmart / Google Shopping prices
  cjKey?: string; // CJdropshipping: real supplier prices
  pagespeedKey?: string; // Google PageSpeed Insights: real speed and SEO scores
  google?: {
    clientId: string;
    clientSecret: string;
    refreshToken?: string; // long-lived; set after the Chairman connects the account
    email?: string;
    services: string[]; // what the Chairman wants agents to use
    granted?: string[]; // what the stored token was actually granted
    allowAutoSend: boolean; // may Auto mode send emails without asking?
  };
  shopify?: { shop: string; token?: string; clientId?: string; clientSecret?: string; allowAuto: boolean };
  fbads?: { token: string; accountId: string; maxDailyBudget: number; allowAuto: boolean };
}

function key() {
  return crypto.createHash("sha256").update(process.env.AUTH_SECRET ?? "dev").digest();
}

export function enc(text: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}

export function dec(b64: string) {
  const buf = Buffer.from(b64, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
}

export async function getSecrets(projectId: string): Promise<Secrets> {
  const p = await db.project.findUnique({ where: { id: projectId }, select: { secrets: true } });
  if (!p?.secrets) return {};
  try {
    return JSON.parse(dec(p.secrets));
  } catch {
    return {};
  }
}

export async function saveSecrets(projectId: string, s: Secrets) {
  await db.project.update({ where: { id: projectId }, data: { secrets: enc(JSON.stringify(s)) } });
}

/** What the UI may see: never the tokens/passwords themselves. */
export function publicView(s: Secrets) {
  return {
    github: s.github ? { repo: s.github.repo, branch: s.github.branch, hasToken: !!s.github.token } : null,
    email: s.email
      ? {
          fromName: s.email.fromName,
          fromEmail: s.email.fromEmail,
          signature: s.email.signature,
          dailyCap: s.email.dailyCap,
          officeStart: s.email.officeStart ?? 9,
          officeEnd: s.email.officeEnd ?? 17,
          timezone: s.email.timezone ?? "UTC",
          smtpHost: s.email.smtp.host,
          smtpPort: s.email.smtp.port,
          smtpUser: s.email.smtp.user,
          hasSmtpPass: !!s.email.smtp.pass,
          imapHost: s.email.imap?.host ?? "",
          imapPort: s.email.imap?.port ?? 993,
          hasImap: !!s.email.imap,
        }
      : null,
    access: (s.access ?? []).map((a) => ({ affiliate: !!a.affiliate, id: a.id, label: a.label, type: a.type, url: a.url, username: a.username, port: a.port ?? null, loginUrl: a.loginUrl ?? "", siteUrl: a.siteUrl ?? "", rootDir: a.rootDir ?? "", teamId: a.teamId ?? "", notes: a.notes, hasSecret: !!a.secret })),
    amazonTag: s.amazonTag ?? "",
    hasSerpKey: !!s.serpKey,
    hasCjKey: !!s.cjKey,
    hasPagespeedKey: !!s.pagespeedKey,
    google: s.google ? { clientId: s.google.clientId, hasSecret: !!s.google.clientSecret, connected: !!s.google.refreshToken, email: s.google.email ?? "", services: s.google.services, granted: s.google.granted ?? [], allowAutoSend: s.google.allowAutoSend } : null,
    shopify: s.shopify ? { shop: s.shopify.shop, clientId: s.shopify.clientId ?? "", hasToken: !!s.shopify.token, hasSecret: !!s.shopify.clientSecret, allowAuto: s.shopify.allowAuto } : null,
    fbads: s.fbads ? { accountId: s.fbads.accountId, maxDailyBudget: s.fbads.maxDailyBudget, allowAuto: s.fbads.allowAuto, hasToken: !!s.fbads.token } : null,
  };
}
