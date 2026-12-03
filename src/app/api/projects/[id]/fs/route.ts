import { handle, requireProject } from "@/lib/auth";
import { tree } from "@/lib/projectfs";

// The project folder as a tree (files and folders) for the code editor.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/fs">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await tree(id));
});
