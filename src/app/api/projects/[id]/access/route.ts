import crypto from "node:crypto";
import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSecrets, publicView, saveSecrets, type AccessEntry } from "@/lib/secrets";

// Everyone in the project may see WHICH access exists (labels, never secrets); only the Chairman changes it.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/access">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(publicView(await getSecrets(id)).access);
});

const schema = z.object({
  id: z.string().optional(),
  label: z.string().trim().min(1).max(80),
  type: z.enum(["wordpress", "login", "ftp", "sftp", "gsc", "other"]),
  url: z.string().trim().max(300).default(""),
  username: z.string().trim().max(200).default(""),
  secret: z.string().max(12000).optional(), // blank keeps the stored one
  port: z.number().int().min(1).max(65535).optional(),
  loginUrl: z.string().trim().max(300).optional(),
  siteUrl: z.string().trim().max(300).optional(),
  rootDir: z.string().trim().max(300).optional(),
  notes: z.string().max(4000).default(""),
  affiliate: z.boolean().optional(),
  teamId: z.string().max(60).optional(),
});

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/access">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid access details" }, { status: 400 });
  const d = parsed.data;
  const s = await getSecrets(id);
  const list = s.access ?? [];
  const old = d.id ? list.find((a) => a.id === d.id) : undefined;
  const secret = d.secret || old?.secret || "";

  const need = (cond: boolean, msg: string) => (cond ? null : msg);
  const problem =
    (d.type === "wordpress" && (need(!!d.url, "Site URL is required") || need(!!d.username, "WordPress username is required") || need(!!secret, "Application password is required"))) ||
    (d.type === "login" && (need(!!d.url, "Site URL is required") || need(!!d.username, "Username is required") || need(!!secret, "Password is required"))) ||
    ((d.type === "ftp" || d.type === "sftp") && (need(!!d.url, "Host is required") || need(!!d.username, "Username is required") || need(!!secret, "Password (or private key) is required"))) ||
    (d.type === "gsc" && (need(!!d.siteUrl, "Search Console property is required (e.g. sc-domain:example.com)") || need(!!secret, "Service-account JSON is required"))) ||
    null;
  if (problem) return Response.json({ error: problem }, { status: 400 });
  if (d.type === "gsc") {
    try {
      const j = JSON.parse(secret);
      if (!j.client_email || !j.private_key) throw new Error();
    } catch {
      return Response.json({ error: "That is not a service-account JSON file (needs client_email and private_key)" }, { status: 400 });
    }
  }

  if (d.teamId && !(await db.agent.findFirst({ where: { id: d.teamId, projectId: id } }))) return Response.json({ error: "That team head is not in this project" }, { status: 400 });
  const entry: AccessEntry = {
    id: old?.id ?? crypto.randomBytes(5).toString("hex"),
    label: d.label,
    type: d.type,
    url: d.url,
    username: d.username,
    secret,
    port: d.port,
    loginUrl: d.loginUrl || undefined,
    siteUrl: d.siteUrl || undefined,
    rootDir: d.rootDir || undefined,
    teamId: d.teamId || undefined,
    notes: d.notes,
    affiliate: (d.type === "login" || d.type === "wordpress") && d.affiliate ? true : undefined,
  };
  const next = old ? list.map((a) => (a.id === old.id ? entry : a)) : [...list, entry];
  if (next.length > 30) return Response.json({ error: "Too many access entries (max 30)" }, { status: 400 });
  await saveSecrets(id, { ...s, access: next });
  return Response.json(publicView({ ...s, access: next }).access);
});

export const DELETE = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/access">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const target = new URL(req.url).searchParams.get("id");
  const s = await getSecrets(id);
  const next = (s.access ?? []).filter((a) => a.id !== target);
  await saveSecrets(id, { ...s, access: next });
  return Response.json(publicView({ ...s, access: next }).access);
});
