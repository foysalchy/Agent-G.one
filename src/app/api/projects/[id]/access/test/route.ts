import path from "node:path";
import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { getSecrets } from "@/lib/secrets";
import { redact, testAccess } from "@/lib/access";

// "Test connection": proves the stored credentials work without any agent involved.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/access/test">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = z.object({ id: z.string() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "id required" }, { status: 400 });
  const entries = (await getSecrets(id)).access ?? [];
  const e = entries.find((a) => a.id === parsed.data.id);
  if (!e) return Response.json({ error: "Access entry not found" }, { status: 404 });
  try {
    const message = await testAccess(e, path.join(process.cwd(), "workspace", id, ".qa"));
    return Response.json({ ok: true, message });
  } catch (err) {
    return Response.json({ ok: false, message: redact(err instanceof Error ? err.message : "Test failed", entries) });
  }
});
