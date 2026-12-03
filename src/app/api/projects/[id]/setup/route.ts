import { handle, requireProject } from "@/lib/auth";
import { setupGuide } from "@/lib/setupGuide";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/setup">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await setupGuide(id));
});
