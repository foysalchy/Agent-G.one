import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireMember } from "@/lib/auth";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/workspaces/[id]/members">) => {
  const { id } = await ctx.params;
  await requireMember(id);
  const members = await db.member.findMany({
    where: { workspaceId: id },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  return Response.json(members.map((m) => ({ ...m.user, memberId: m.id, role: m.role })));
});

// Add an existing registered user to the workspace by email.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/workspaces/[id]/members">) => {
  const { id } = await ctx.params;
  await requireMember(id, "ADMIN");
  const parsed = z
    .object({ email: z.string().email(), role: z.enum(["ADMIN", "MEMBER", "VIEWER"]).default("MEMBER") })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Valid email required" }, { status: 400 });
  const user = await db.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  if (!user) return Response.json({ error: "No registered user with that email. Ask them to sign up first." }, { status: 404 });
  const m = await db.member.upsert({
    where: { userId_workspaceId: { userId: user.id, workspaceId: id } },
    update: { role: parsed.data.role },
    create: { userId: user.id, workspaceId: id, role: parsed.data.role },
  });
  return Response.json(m);
});
