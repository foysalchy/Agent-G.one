import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, handle, requireProject } from "@/lib/auth";
import { discuss } from "@/lib/meetingLive";

// "Let them discuss": the agents talk to each other for 1-3 rounds without waiting for you.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/meetings/[id]/discuss">) => {
  const { id } = await ctx.params;
  const meeting = await db.meeting.findUnique({ where: { id } });
  if (!meeting) throw new HttpError(404, "Meeting not found");
  await requireProject(meeting.projectId, "MEMBER");
  if (!meeting.live || meeting.status !== "OPEN") return Response.json({ error: "Only an open live meeting can continue" }, { status: 400 });
  const parsed = z.object({ rounds: z.number().int().min(1).max(3).default(1) }).safeParse(await req.json().catch(() => ({})));
  try {
    const started = discuss(id, parsed.success ? parsed.data.rounds : 1);
    return Response.json({ started });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 502 });
  }
});
