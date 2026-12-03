import { handle, requireProject } from "@/lib/auth";
import { chatBrief } from "@/lib/chat";
import { startRun } from "@/lib/engine";

// Start the build: the CEO receives the whole planning chat (incl. any SRS) as the brief.
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/chat/start">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const brief = await chatBrief(id);
  if (!brief) return Response.json({ error: "Chat with the team first (share your SRS or requirements)." }, { status: 400 });
  try {
    const run = await startRun(id, "Build the project per the Chairman's SRS (team chat)", brief, "CHAT");
    return Response.json(run);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not start" }, { status: 400 });
  }
});
