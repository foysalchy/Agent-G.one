// One daily start time for all autopilot jobs: every job's time follows from it.
// (Imports nothing from the server, so the setup screen can use the same words.)

export const HUNT_JOB = /lead hunting|new leads|website finder/i;
export const MAIL_JOB = /proposals/i;
export const REPLY_JOB = /inbox|answer replies/i;
export const DELIVERY_JOB = /client delivery/i;

const DAY = 1440;
const WEEK = 10080;

export type PlanJob = { name: string; every: number; startAfter: number };

/** Minutes between two runs. Day-sized so a job keeps its time of day; reply checks stay frequent. */
export function everyFor(job: PlanJob, saver: boolean) {
  if (HUNT_JOB.test(job.name) || MAIL_JOB.test(job.name) || DELIVERY_JOB.test(job.name)) return DAY;
  if (REPLY_JOB.test(job.name)) return job.every * (saver ? 3 : 1);
  if (job.every >= WEEK) return WEEK;
  return Math.min(Math.ceil((job.every * (saver ? 3 : 1)) / DAY) * DAY, WEEK * 2);
}

/** Minutes after the daily start time. A second hunting job follows an hour after the first. */
export function offsetFor(job: PlanJob, jobs: PlanJob[]) {
  const hunt = jobs.filter((j) => HUNT_JOB.test(j.name)).findIndex((j) => j.name === job.name);
  if (hunt >= 0) return hunt * 60;
  // the first weekly report comes a day later, after there is something to report
  return job.every >= WEEK ? job.startAfter + 180 : job.startAfter;
}

/** What the screen says about when a job runs. */
export function whenText(job: PlanJob, jobs: PlanJob[], saver: boolean, flow: boolean) {
  const hunting = jobs.some((j) => HUNT_JOB.test(j.name));
  if (flow && hunting && MAIL_JOB.test(job.name)) return "by itself, after lead hunting";
  if (REPLY_JOB.test(job.name)) return "by itself, within minutes of a client's mail";
  if (DELIVERY_JOB.test(job.name)) return "by itself, when a client project is waiting";
  const every = everyFor(job, saver);
  const rhythm = every >= WEEK && every % WEEK === 0 ? (every === WEEK ? "once a week" : `every ${every / WEEK} weeks`) : every === DAY ? "every day" : `every ${every / DAY} days`;
  const hunt = jobs.filter((j) => HUNT_JOB.test(j.name)).findIndex((j) => j.name === job.name);
  if (hunt === 0 || (!hunting && job === jobs[0])) return `${rhythm}, at your start time`;
  if (hunt > 0) return `${rhythm}, ${hunt} hour later`;
  return `${rhythm}, after the start time`;
}

/** The chosen moment, moved to tomorrow if it has already passed. */
export function firstStart(startAt: string, now = Date.now()) {
  let at = new Date(startAt).getTime();
  while (at < now - 60_000) at += DAY * 60_000;
  return at;
}
