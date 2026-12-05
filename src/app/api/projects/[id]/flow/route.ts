import { z } from "zod";
import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";
import { retime } from "@/lib/autopilot";
import { getSecrets, saveSecrets } from "@/lib/secrets";
import { HUNT_JOB, MAIL_JOB, waitingLeads } from "@/lib/flow";
import { nextStep } from "@/lib/nonstop";
import { targetsSchema } from "@/lib/targetSchema";
import { inboxCheck } from "@/lib/outreach";

async function view(projectId: string) {
  const [s, project, jobs, waiting, queued, all] = await Promise.all([
    getSecrets(projectId),
    db.project.findUniqueOrThrow({ where: { id: projectId }, select: { autoMode: true } }),
    db.schedule.findMany({ where: { projectId, enabled: true } }),
    waitingLeads(projectId),
    db.schedule.findFirst({ where: { projectId, enabled: true, name: "Once: auto handoff" } }),
    db.schedule.findMany({ where: { projectId }, select: { name: true } }),
  ]);
  return {
    on: !s.flowOff,
    autoMode: project.autoMode,
    // sales jobs exist, switched on or not
    sales: all.some((j) => HUNT_JOB.test(j.name) || MAIL_JOB.test(j.name)),
    targets: s.targets ?? [],
    hunt: jobs.some((j) => HUNT_JOB.test(j.name)),
    mail: jobs.some((j) => MAIL_JOB.test(j.name)),
    replies: jobs.some((j) => /inbox|answer replies/i.test(j.name)),
    email: !!s.email?.smtp?.pass,
    inbox: !!s.email?.imap,
    inboxCheck: inboxCheck(projectId),
    officeOnly: !!s.officeOnly,
    nonStop: !!s.nonStop,
    now: s.nonStop ? (await nextStep(projectId)).why : "",
    hours: `${s.email?.officeStart ?? 9}:00-${s.email?.officeEnd ?? 17}:00 ${s.email?.timezone ?? "UTC"}`,
    waiting: waiting.length,
    queuedAt: queued?.nextRunAt ?? null,
    startAt: jobs.filter((j) => HUNT_JOB.test(j.name)).sort((a, b) => +a.createdAt - +b.createdAt)[0]?.nextRunAt ?? null,
  };
}

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/flow">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await view(id));
});

export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/flow">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const p = z.object({ on: z.boolean().optional(), targets: targetsSchema.optional(), officeOnly: z.boolean().optional(), nonStop: z.boolean().optional(), startAt: z.iso.datetime().optional() }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Invalid setting" }, { status: 400 });
  const { on, targets, officeOnly, nonStop, startAt } = p.data;
  if (targets) await saveSecrets(id, { ...(await getSecrets(id)), targets });
  // giving a daily time ends the 24/7 mode
  if (nonStop !== undefined || startAt) await saveSecrets(id, { ...(await getSecrets(id)), nonStop: startAt ? false : nonStop });
  if (officeOnly !== undefined) await saveSecrets(id, { ...(await getSecrets(id)), officeOnly });
  if (on !== undefined) {
    await saveSecrets(id, { ...(await getSecrets(id)), flowOff: !on });
    // switching it off also drops a handoff that is still waiting
    if (!on) await db.schedule.deleteMany({ where: { projectId: id, name: "Once: auto handoff" } });
  }
  if (startAt) {
    try {
      await retime(id, startAt);
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "Could not save the time" }, { status: 400 });
    }
  }
  return Response.json(await view(id));
});
