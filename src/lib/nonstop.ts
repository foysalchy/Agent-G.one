// 24/7 mode: no fixed time. When the team is free, the next piece of sales work starts by itself.
// The limits below keep it from burning money when there is nothing useful to do.

import { db } from "./db";
import { getSecrets } from "./secrets";
import { DELIVERY_JOB, HUNT_JOB } from "./dayPlan";
import { clientWorkWaiting, MAIL_JOB, QUEUE, waitingLeads } from "./flow";

const MINUTE = 60_000;
const REST = 5 * MINUTE; // between two rounds
const AFTER_FAILURES = 60 * MINUTE;
const AFTER_DRY_SEARCH = 60 * MINUTE;
const DELIVERY_GAP = 180 * MINUTE;
const MAIL_RETRY = 180 * MINUTE;
const DEFAULT_TOKEN_CAP = 1_000_000; // used when a job has no budget of its own: non-stop is never unlimited

export type Step = { jobId?: string; handOver?: boolean; why: string };

/** What the team should do now. `why` is shown on the screen. */
export async function nextStep(projectId: string, now = Date.now()): Promise<Step> {
  const jobs = await db.schedule.findMany({ where: { projectId, enabled: true } });
  const recent = await db.run.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take: 2 });
  if (recent.some((r) => r.status === "RUNNING")) return { why: "the team is working now" };
  const since = (at: Date | null | undefined) => (at ? now - at.getTime() : Infinity);
  if (recent.length === 2 && recent.every((r) => r.status === "FAILED") && since(recent[0].finishedAt) < AFTER_FAILURES)
    return { why: "the last two runs failed (check the AI credit and the run log); trying again within an hour" };
  if (since(recent[0]?.finishedAt) < REST) return { why: "a short rest between two rounds" };
  const queued = jobs.find((j) => j.name === QUEUE);
  if (queued && queued.nextRunAt.getTime() <= now + 11 * MINUTE) return { why: "the mail team is next" };

  const delivery = jobs.find((j) => DELIVERY_JOB.test(j.name));
  if (delivery && since(delivery.lastRunAt) >= DELIVERY_GAP && (await clientWorkWaiting(projectId))) return { jobId: delivery.id, why: "a client project is waiting" };

  const hunting = jobs.filter((j) => HUNT_JOB.test(j.name)).sort((a, b) => (a.lastRunAt?.getTime() ?? 0) - (b.lastRunAt?.getTime() ?? 0));
  if (!hunting.length) return { why: "lead hunting is switched off" };
  const used = await db.run.aggregate({ where: { projectId, createdAt: { gte: new Date(now - 86_400_000) } }, _sum: { tokensIn: true, tokensOut: true } });
  const tokens = (used._sum.tokensIn ?? 0) + (used._sum.tokensOut ?? 0);

  // no point searching for more while two days of mail are already waiting
  const mailCap = (await getSecrets(projectId)).email?.dailyCap || 20;
  const waiting = (await waitingLeads(projectId)).length;
  if (waiting >= Math.min(mailCap * 2, 50)) {
    const mail = jobs.find((j) => MAIL_JOB.test(j.name));
    const why = `${waiting} checked leads are waiting for the daily mail limit; searching goes on when some have been written to`;
    return !queued && mail && since(recent[0]?.createdAt) >= MAIL_RETRY ? { handOver: true, why } : { why };
  }

  let dry = false;
  for (const job of hunting) {
    const cap = job.dailyTokenCap || DEFAULT_TOKEN_CAP;
    if (tokens >= cap) return { why: `today's AI budget is used up (${cap.toLocaleString()} tokens in 24 hours)` };
    const last = await db.run.findFirst({ where: { projectId, goal: job.goal }, orderBy: { createdAt: "desc" } });
    if (last?.finishedAt && since(last.finishedAt) < AFTER_DRY_SEARCH && !(await db.lead.count({ where: { projectId, createdAt: { gte: last.createdAt } } }))) {
      dry = true;
      continue;
    }
    return { jobId: job.id, why: "searching for new leads" };
  }
  return { why: dry ? "the last search found nothing new; searching again within an hour" : "waiting" };
}
