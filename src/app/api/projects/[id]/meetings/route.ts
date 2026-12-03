import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { discuss } from "@/lib/meetingLive";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/meetings">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await db.meeting.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 50 }));
});

// The Chairman starts a live meeting with chosen people. They talk, you can speak/type, share your screen, and end it for minutes.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/meetings">) => {
  const { id } = await ctx.params;
  const { user } = await requireProject(id, "MEMBER");
  const parsed = z
    .object({ topic: z.string().trim().min(3).max(200), participantIds: z.array(z.string()).min(1).max(8), agenda: z.string().max(2000).optional(), kickoff: z.boolean().optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Give the meeting a topic and pick 1-8 people" }, { status: 400 });
  const people = await db.agent.findMany({ where: { projectId: id, id: { in: parsed.data.participantIds } } });
  if (!people.length) return Response.json({ error: "None of those people are in this project" }, { status: 400 });

  const m = await db.meeting.create({
    data: { projectId: id, topic: parsed.data.topic, convener: user.name, live: true, participants: JSON.stringify(people.map((p) => p.id)) },
  });
  await db.message.create({
    data: {
      projectId: id,
      meetingId: m.id,
      authorType: "SYSTEM",
      authorName: "Meeting",
      content: `${user.name} started a meeting: ${m.topic}.${parsed.data.agenda ? ` Agenda: ${parsed.data.agenda}.` : ""} In the room: ${people.map((p) => `${p.persona || p.name} (${p.role})`).join(", ")}.`,
    },
  });
  if (parsed.data.kickoff) {
    try {
      discuss(m.id, 1);
    } catch {
      /* no API key: the room still opens */
    }
  }
  return Response.json(m);
});
