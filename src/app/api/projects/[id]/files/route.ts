import { handle, requireProject } from "@/lib/auth";
import { listProjectFiles, readProjectFile } from "@/lib/engine";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/files">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const p = new URL(req.url).searchParams.get("path");
  if (!p) return Response.json({ files: await listProjectFiles(id) });
  try {
    return Response.json({ path: p, content: await readProjectFile(id, p) });
  } catch {
    return Response.json({ error: "File not found" }, { status: 404 });
  }
});
