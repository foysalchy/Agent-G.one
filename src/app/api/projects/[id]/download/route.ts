import { handle, requireProject } from "@/lib/auth";
import { zipProject } from "@/lib/engine";

// Download the whole project folder as a zip.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/download">) => {
  const { id } = await ctx.params;
  const { project } = await requireProject(id);
  const name = project.name.replace(/[^\w-]+/g, "-").slice(0, 60) || "project";
  return new Response(new Uint8Array(await zipProject(id)), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}.zip"` },
  });
});
