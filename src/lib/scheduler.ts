import { db } from "./db";
import { startRun } from "./engine";
import { clientWorkWaiting, handOver, releaseQueued, REPLY_JOB, runsByFlow } from "./flow";
import { nextStep } from "./nonstop";
import { getSecrets } from "./secrets";
import { DELIVERY_JOB } from "./dayPlan";
import { hasNewMail, newClientMail } from "./outreach";

const g = globalThis as unknown as { schedulerTimer?: ReturnType<typeof setInterval>; mailCheckedAt?: number; mailChecking?: boolean; mailHandled?: Map<string, number> };

const MAIL_CHECK_MS = 2 * 60_000;

async function tokensLast24h(projectId: string) {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const a = await db.run.aggregate({ where: { projectId, createdAt: { gte: since } }, _sum: { tokensIn: true, tokensOut: true } });
  return (a._sum.tokensIn ?? 0) + (a._sum.tokensOut ?? 0);
}

/** Starts one scheduled run unless a guard blocks it. Returns a short note for the UI. */
export async function fire(scheduleId: string, force = false) {
  const s = await db.schedule.findUnique({ where: { id: scheduleId } });
  if (!s) return "Schedule not found";
  const now = new Date();
  let next = new Date(now.getTime() + s.intervalMinutes * 60_000);
  let note = "";
  // "Run now" (force) always runs; by its own clock a job may have nothing to do
  if (!force && (await runsByFlow(s))) note = "Not run by the clock: it starts by itself after lead hunting (Sales flow)";
  else if (!force && REPLY_JOB.test(s.name) && (await hasNewMail(s.projectId)) === false) note = "No new mail, so no AI was used";
  else if (!force && DELIVERY_JOB.test(s.name) && !(await clientWorkWaiting(s.projectId))) note = "No client project is waiting, so no AI was used";
  else if (await db.run.findFirst({ where: { projectId: s.projectId, status: "RUNNING" } })) {
    // another job of this project is working: queue this one again shortly instead of losing its turn
    next = new Date(now.getTime() + 10 * 60_000);
    note = "Waiting: another run is in progress, will try again in 10 minutes";
  } else if (!force && s.dailyTokenCap > 0 && (await tokensLast24h(s.projectId)) >= s.dailyTokenCap) note = `Skipped: ${s.dailyTokenCap.toLocaleString()} tokens/24h budget reached`;
  else {
    try {
      const run = await startRun(s.projectId, s.goal, undefined, "SCHEDULE");
      note = `Started run ${run.id}`;
    } catch (e) {
      note = `Failed to start: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  // "Once: " jobs were only waiting for the team to be free: switch off after they start
  const once = s.name.startsWith("Once: ");
  if (once && !note.startsWith("Started")) next = new Date(now.getTime() + 10 * 60_000);
  await db.schedule.update({ where: { id: s.id }, data: { ...(once && note.startsWith("Started") ? { enabled: false } : {}), lastRunAt: now, nextRunAt: next, lastNote: `${now.toISOString().slice(0, 16).replace("T", " ")} UTC - ${note}` } });
  return note;
}

/** A client's mail is answered within minutes, not at the reply job's next turn. Looking costs no AI. */
export async function watchReplies() {
  if (g.mailChecking || Date.now() - (g.mailCheckedAt ?? 0) < MAIL_CHECK_MS - 5_000) return;
  g.mailChecking = true;
  g.mailCheckedAt = Date.now();
  const handled = (g.mailHandled ??= new Map());
  try {
    const jobs = (await db.schedule.findMany({ where: { enabled: true } })).filter((s) => REPLY_JOB.test(s.name));
    for (const job of jobs) {
      const uid = await newClientMail(job.projectId);
      // each mail starts the team once; if that run fails, the job's regular turn picks it up
      if (!uid || uid <= (handled.get(job.projectId) ?? 0)) continue;
      if (await db.run.findFirst({ where: { projectId: job.projectId, status: "RUNNING" } })) {
        g.mailCheckedAt = 0; // look again at the next tick
        continue;
      }
      if ((await fire(job.id)).startsWith("Started")) handled.set(job.projectId, uid);
    }
  } catch (e) {
    console.error("reply watch failed", e);
  } finally {
    g.mailChecking = false;
  }
}

/** Projects without a fixed time: whoever is next starts as soon as the team is free. */
export async function keepWorking() {
  const projects = await db.schedule.findMany({ where: { enabled: true }, select: { projectId: true }, distinct: ["projectId"] });
  for (const { projectId } of projects) {
    try {
      if (!(await getSecrets(projectId)).nonStop) continue;
      const step = await nextStep(projectId);
      if (step.jobId) await fire(step.jobId);
      else if (step.handOver) await handOver(projectId, { fresh: [], hunted: false, rest: true }, (id, goal, brief, source) => startRun(id, goal, brief, source), async () => {});
    } catch (e) {
      console.error("non-stop step failed", e);
    }
  }
}

async function tick() {
  try {
    await releaseQueued();
    const due = await db.schedule.findMany({ where: { enabled: true, nextRunAt: { lte: new Date() } }, orderBy: { nextRunAt: "asc" } });
    for (const s of due) await fire(s.id);
    await keepWorking();
    void watchReplies();
  } catch (e) {
    console.error("scheduler tick failed", e);
  }
}

/** Called once when the server boots. Recovers runs orphaned by a restart and starts the 60s scheduler loop. */
export async function startScheduler() {
  if (g.schedulerTimer) return;
  // Nothing is running in this fresh process, so any RUNNING run was interrupted by a restart.
  await db.run.updateMany({ where: { status: "RUNNING" }, data: { status: "FAILED", result: "Interrupted by a server restart", finishedAt: new Date() } }).catch(() => {});
  g.schedulerTimer = setInterval(() => void tick(), 60_000);
  void tick();
}
