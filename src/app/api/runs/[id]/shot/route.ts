import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { readShot } from "@/lib/engine";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/runs/[id]/shot">) => {
  const { id } = await ctx.params;
  const run = await db.run.findUnique({ where: { id } });
  if (!run) return Response.json({ error: "Run not found" }, { status: 404 });
  await requireProject(run.projectId);
  const name = new URL(req.url).searchParams.get("name") ?? "";
  try {
    return new Response(new Uint8Array(await readShot(run.projectId, name)), { headers: { "content-type": "image/png", "cache-control": "private, max-age=3600" } });
  } catch {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
});
