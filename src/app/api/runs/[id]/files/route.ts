import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { readProjectFile } from "@/lib/engine";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/runs/[id]/files">) => {
  const { id } = await ctx.params;
  const run = await db.run.findUnique({ where: { id } });
  if (!run) return Response.json({ error: "Run not found" }, { status: 404 });
  await requireProject(run.projectId);
  const p = new URL(req.url).searchParams.get("path");
  if (!p) return Response.json({ error: "path required" }, { status: 400 });
  try {
    return Response.json({ path: p, content: await readProjectFile(run.projectId, p) });
  } catch {
    return Response.json({ error: "File not found" }, { status: 404 });
  }
});
