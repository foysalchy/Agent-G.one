import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { pushProject } from "@/lib/engine";

// Chairman pushes the whole project folder to the connected GitHub repo as one commit.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/github">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = z.object({ message: z.string().min(1).max(200).default("Update from AigentG") }).safeParse(await req.json().catch(() => ({})));
  try {
    const r = await pushProject(id, parsed.success ? parsed.data.message : "Update from AigentG");
    return Response.json(r);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Push failed" }, { status: 502 });
  }
});
