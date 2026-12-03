import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { getCompany } from "@/lib/company";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/company">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await getCompany(id));
});

const short = z.string().max(300).default("");
const long = z.string().max(3000).default("");

export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/company">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const p = z.object({ name: short, website: short, about: long, services: long, brand: long, clients: short, location: short, meetings: short, promise: long }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Some text is too long" }, { status: 400 });
  await db.project.update({ where: { id }, data: { company: JSON.stringify(p.data) } });
  return Response.json({ ok: true });
});
