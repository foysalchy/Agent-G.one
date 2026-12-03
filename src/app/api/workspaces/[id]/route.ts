import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireMember } from "@/lib/auth";
import { costUsd } from "@/lib/usage";

// The owner records how much prepaid credit they loaded; the dashboard then shows an estimated balance.
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/workspaces/[id]">) => {
  const { id } = await ctx.params;
  await requireMember(id, "ADMIN");
  const parsed = z.object({ creditUsd: z.number().min(0).max(1_000_000) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "creditUsd required" }, { status: 400 });
  const runs = await db.run.findMany({ where: { project: { workspaceId: id } }, select: { tokensIn: true, tokensOut: true, costUsd: true } });
  const spent = runs.reduce((a, r) => a + (r.costUsd > 0 ? r.costUsd : costUsd(r.tokensIn, r.tokensOut)), 0);
  const ws = await db.workspace.update({ where: { id }, data: { creditUsd: parsed.data.creditUsd, creditBaseline: spent } });
  return Response.json({ creditUsd: ws.creditUsd });
});
