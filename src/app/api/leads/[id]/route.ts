import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, handle, requireProject } from "@/lib/auth";

export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/leads/[id]">) => {
  const { id } = await ctx.params;
  const lead = await db.lead.findUnique({ where: { id } });
  if (!lead) throw new HttpError(404, "Lead not found");
  await requireProject(lead.projectId, "MEMBER");
  const parsed = z
    .object({ status: z.enum(["NEW", "CONTACTED", "REPLIED", "MEETING", "WON", "LOST", "DO_NOT_CONTACT"]).optional(), notes: z.string().max(2000).optional(), email: z.string().max(200).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid lead update" }, { status: 400 });
  return Response.json(await db.lead.update({ where: { id }, data: parsed.data }));
});
