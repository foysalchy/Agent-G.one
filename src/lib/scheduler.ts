import { db } from "./db";
import { startRun } from "./engine";
import { clientWorkWaiting, REPLY_JOB, runsByFlow } from "./flow";
import { DELIVERY_JOB } from "./dayPlan";
import { hasNewMail } from "./outreach";

const g = globalThis as unknown as { schedulerTimer?: ReturnType<typeof setInterval> };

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

async function tick() {
  try {
    const due = await db.schedule.findMany({ where: { enabled: true, nextRunAt: { lte: new Date() } }, orderBy: { nextRunAt: "asc" } });
    for (const s of due) await fire(s.id);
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
