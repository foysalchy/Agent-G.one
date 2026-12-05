import { z } from "zod";
import { normalizeShop } from "@/lib/shopify";
import { TAG_FORMAT } from "@/lib/affiliate";
import { handle, requireProject } from "@/lib/auth";
import { getSecrets, publicView, saveSecrets, type Secrets } from "@/lib/secrets";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/integrations">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  return Response.json(publicView(await getSecrets(id)));
});

const schema = z.object({
  github: z.object({ repo: z.string().max(200), branch: z.string().max(100).default("main"), token: z.string().max(500).optional() }).nullable().optional(),
  email: z
    .object({
      fromName: z.string().max(100),
      fromEmail: z.string().email(),
      signature: z.string().min(10).max(1000),
      dailyCap: z.number().int().min(1).max(200).default(20),
      officeStart: z.number().int().min(0).max(23).default(9),
      officeEnd: z.number().int().min(1).max(24).default(17),
      timezone: z.string().max(60).default("UTC"),
      smtpHost: z.string().max(200),
      smtpPort: z.number().int().min(1).max(65535),
      smtpUser: z.string().max(200),
      smtpPass: z.string().max(500).optional(),
      imapHost: z.string().max(200).optional(),
      imapPort: z.number().int().min(1).max(65535).optional(),
    })
    .nullable()
    .optional(),
  amazonTag: z.string().trim().max(64).regex(TAG_FORMAT).nullable().optional(),
  serpKey: z.string().trim().max(300).nullable().optional(),
  cjKey: z.string().trim().max(200).nullable().optional(),
  pagespeedKey: z.string().trim().max(200).nullable().optional(),
  google: z.object({ clientId: z.string().max(300), clientSecret: z.string().max(300).optional(), services: z.array(z.enum(["gmail", "drive", "docs", "sheets", "slides", "searchconsole"])).max(6), allowAutoSend: z.boolean().default(false) }).nullable().optional(),
  shopify: z.object({ shop: z.string().max(200), token: z.string().max(300).optional(), clientId: z.string().max(200).optional(), clientSecret: z.string().max(300).optional(), allowAuto: z.boolean().default(false) }).nullable().optional(),
  fbads: z.object({ accountId: z.string().max(40), maxDailyBudget: z.number().positive().max(100000), allowAuto: z.boolean().default(false), token: z.string().max(1000).optional() }).nullable().optional(),
});

// Only the Chairman (owner/admin) manages credentials. Blank secret fields keep the stored value.
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/integrations">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid integration settings (email needs a real sender signature with your name/address; an Amazon tag looks like mystore-20)" }, { status: 400 });
  const cur = await getSecrets(id);
  const next: Secrets = { ...cur };
  const d = parsed.data;

  if (d.github === null) delete next.github;
  else if (d.github) {
    const token = d.github.token || cur.github?.token || "";
    if (!/^[\w.-]+\/[\w.-]+$/.test(d.github.repo)) return Response.json({ error: "Repo must look like owner/name" }, { status: 400 });
    next.github = { repo: d.github.repo, branch: d.github.branch || "main", token };
  }
  if (d.email === null) delete next.email;
  else if (d.email) {
    const e = d.email;
    const pass = e.smtpPass || cur.email?.smtp.pass || "";
    const imapPass = e.smtpPass || cur.email?.imap?.pass || pass;
    next.email = {
      fromName: e.fromName,
      fromEmail: e.fromEmail,
      signature: e.signature,
      dailyCap: e.dailyCap,
      officeStart: e.officeStart,
      officeEnd: e.officeEnd,
      timezone: e.timezone,
      smtp: { host: e.smtpHost, port: e.smtpPort, user: e.smtpUser, pass },
      imap: e.imapHost ? { host: e.imapHost, port: e.imapPort ?? 993, user: e.smtpUser, pass: imapPass } : undefined,
    };
  }
  if (d.google === null) delete next.google;
  else if (d.google) {
    const old = cur.google;
    const secret = d.google.clientSecret || old?.clientSecret || "";
    if (!d.google.clientId.trim() || !secret) return Response.json({ error: "Google client id and client secret are required" }, { status: 400 });
    // a different client invalidates the old refresh token
    const same = old && old.clientId === d.google.clientId.trim();
    next.google = { clientId: d.google.clientId.trim(), clientSecret: secret, services: d.google.services, allowAutoSend: d.google.allowAutoSend, refreshToken: same ? old.refreshToken : undefined, email: same ? old.email : undefined, granted: same ? old.granted : undefined };
  }
  if (d.shopify === null) delete next.shopify;
  else if (d.shopify) {
    let shop: string;
    try {
      shop = normalizeShop(d.shopify.shop);
    } catch (e) {
      return Response.json({ error: (e as Error).message }, { status: 400 });
    }
    const old = cur.shopify?.shop === shop ? cur.shopify : undefined; // another store never inherits saved credentials
    const token = d.shopify.token?.trim() || old?.token;
    const clientId = d.shopify.clientId?.trim() || old?.clientId;
    const clientSecret = d.shopify.clientSecret?.trim() || old?.clientSecret;
    if (!token && !(clientId && clientSecret)) return Response.json({ error: "Give either the client id + client secret, or an Admin API access token" }, { status: 400 });
    next.shopify = { shop, token, clientId, clientSecret, allowAuto: d.shopify.allowAuto };
  }
  if (d.fbads === null) delete next.fbads;
  else if (d.fbads) {
    const accountId = d.fbads.accountId.replace(/^act_/i, "").trim();
    if (!/^\d{5,20}$/.test(accountId)) return Response.json({ error: "Ad account id must be digits (e.g. 1234567890)" }, { status: 400 });
    next.fbads = { accountId, maxDailyBudget: d.fbads.maxDailyBudget, allowAuto: d.fbads.allowAuto, token: d.fbads.token || cur.fbads?.token || "" };
  }
  if (d.amazonTag === null) delete next.amazonTag;
  else if (d.amazonTag) next.amazonTag = d.amazonTag;
  if (d.serpKey === null) delete next.serpKey;
  else if (d.serpKey) next.serpKey = d.serpKey;
  if (d.cjKey === null) delete next.cjKey;
  else if (d.cjKey) next.cjKey = d.cjKey;
  if (d.pagespeedKey === null) delete next.pagespeedKey;
  else if (d.pagespeedKey) next.pagespeedKey = d.pagespeedKey;

  await saveSecrets(id, next);
  return Response.json(publicView(next));
});
