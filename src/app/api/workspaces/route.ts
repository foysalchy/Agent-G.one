import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireUser } from "@/lib/auth";

export const GET = handle(async () => {
  const user = await requireUser();
  const members = await db.member.findMany({ where: { userId: user.id }, include: { workspace: true } });
  return Response.json(members.map((m) => ({ ...m.workspace, role: m.role })));
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const parsed = z.object({ name: z.string().min(1).max(80) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Name required" }, { status: 400 });
  const ws = await db.workspace.create({
    data: { name: parsed.data.name, members: { create: { userId: user.id, role: "OWNER" } } },
  });
  return Response.json(ws);
});
