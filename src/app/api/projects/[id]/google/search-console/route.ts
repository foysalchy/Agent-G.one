import { handle, requireProject } from "@/lib/auth";
import { searchSites } from "@/lib/google";

// "Test connection": which websites can the connected Google account see?
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/google/search-console">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  try {
    return Response.json({ sites: await searchSites(id) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
});
