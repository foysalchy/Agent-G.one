import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { startRun } from "@/lib/engine";

// The Chairman gives a direct order; the CEO routes it to the right person and the team executes it.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/command">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = z.object({ text: z.string().trim().min(3).max(4000) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Write the command (at least a few words)" }, { status: 400 });
  const goal = parsed.data.text;
  const brief =
    "DIRECT COMMAND FROM THE CHAIRMAN. Route it to the right person or department and make sure it is carried out; do only what is asked. " +
    "Facebook/Meta advertising belongs to the Ads Manager (fb_ads_* tools); money-spending steps need the Chairman's approval. Report exactly what was done, with numbers.\n\nCommand: " +
    goal;
  try {
    const run = await startRun(id, `Command: ${goal.slice(0, 200)}`, brief, "MANUAL");
    return Response.json({ runId: run.id });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not start" }, { status: 502 });
  }
});
