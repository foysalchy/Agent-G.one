import { db } from "./db";
import { startRun } from "./engine";

export type CycleStart = { state: "started"; runId: string } | { state: "queued" } | { state: "failed"; error: string };

/**
 * Starts the job now, or leaves it with the scheduler (as a "Once: " job) while the team is busy.
 * With `keep`, a job that cannot start (e.g. no AI key yet) also waits there instead of being lost.
 */
export async function startOrQueue(projectId: string, queueName: string, title: string, brief: string, keep = false): Promise<CycleStart> {
  const name = `Once: ${queueName}`;
  const queue = () => db.schedule.create({ data: { projectId, name, goal: brief, intervalMinutes: 10, dailyTokenCap: 0, nextRunAt: new Date(Date.now() + 60_000) } });
  await db.schedule.deleteMany({ where: { projectId, name } });
  if (await db.run.findFirst({ where: { projectId, status: "RUNNING" } })) {
    await queue();
    return { state: "queued" };
  }
  try {
    const run = await startRun(projectId, title, brief);
    return { state: "started", runId: run.id };
  } catch (e) {
    if (keep) await queue();
    return { state: "failed", error: e instanceof Error ? e.message : "Could not start the team" };
  }
}
