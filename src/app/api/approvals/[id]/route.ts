import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, handle, requireProject } from "@/lib/auth";

// Only the Chairman (owner/admin) decides.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/approvals/[id]">) => {
  const { id } = await ctx.params;
  const ap = await db.approval.findUnique({ where: { id } });
  if (!ap) throw new HttpError(404, "Approval not found");
  const { user } = await requireProject(ap.projectId, "ADMIN");
  const parsed = z.object({ decision: z.enum(["APPROVE", "REJECT"]) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "decision must be APPROVE or REJECT" }, { status: 400 });
  // updateMany makes the decision atomic: only a still-pending request can be decided.
  const r = await db.approval.updateMany({
    where: { id, status: "PENDING" },
    data: { status: parsed.data.decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedBy: user.name, decidedAt: new Date() },
  });
  if (r.count === 0) return Response.json({ error: "Already decided" }, { status: 409 });
  return Response.json({ ok: true });
});
