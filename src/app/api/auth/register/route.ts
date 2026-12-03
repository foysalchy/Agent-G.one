import { z } from "zod";
import { db } from "@/lib/db";
import { createSession, handle, hashPassword } from "@/lib/auth";

const schema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email().max(200),
  password: z.string().min(8).max(200),
});

export const POST = handle(async (req: Request) => {
  // on a public server (ALLOW_SIGNUP=false) only the very first account can be created
  if (process.env.ALLOW_SIGNUP === "false" && (await db.user.count()) > 0) return Response.json({ error: "Sign-up is closed on this server. Ask the owner for access." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Name, valid email and 8+ char password required" }, { status: 400 });
  const { name, password } = parsed.data;
  const email = parsed.data.email.toLowerCase();
  if (await db.user.findUnique({ where: { email } })) {
    return Response.json({ error: "Email already registered" }, { status: 409 });
  }
  const user = await db.user.create({
    data: {
      name,
      email,
      passwordHash: await hashPassword(password),
      memberships: { create: { role: "OWNER", workspace: { create: { name: `${name}'s Workspace` } } } },
    },
  });
  await createSession(user.id);
  return Response.json({ ok: true });
});
