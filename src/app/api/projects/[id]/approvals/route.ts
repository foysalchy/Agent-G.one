import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/approvals">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await db.approval.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 100 }));
});
