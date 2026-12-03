import { db } from "@/lib/db";
import { HttpError, handle, requireProject } from "@/lib/auth";
import { conclude, isBusy } from "@/lib/meetingLive";

// End the meeting: the first participant writes the decision and action items.
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/meetings/[id]/end">) => {
  const { id } = await ctx.params;
  const meeting = await db.meeting.findUnique({ where: { id } });
  if (!meeting) throw new HttpError(404, "Meeting not found");
  await requireProject(meeting.projectId, "MEMBER");
  if (meeting.status !== "OPEN") return Response.json({ error: "Already ended" }, { status: 400 });
  if (isBusy(id)) return Response.json({ error: "They are still talking. Try again in a few seconds." }, { status: 409 });
  try {
    return Response.json({ decision: meeting.live ? await conclude(id) : (await db.meeting.update({ where: { id }, data: { status: "DECIDED", finishedAt: new Date() } })).decision });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 502 });
  }
});
