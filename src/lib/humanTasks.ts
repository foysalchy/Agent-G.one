import { db } from "./db";

/** Work only a person can do (technical website problems, missing access, a sale to confirm). */
export interface NewTask {
  title: string;
  details: string;
  priority: string;
  by: string;
  runId?: string;
  kind?: "TASK" | "MEETING" | "PRICE";
  leadId?: string;
}

const PRIORITIES = ["HIGH", "NORMAL", "LOW"];
const same = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ").trim() === b.toLowerCase().replace(/\s+/g, " ").trim();

/** An open task with the same title is updated instead of listed twice. */
export async function saveHumanTask(projectId: string, t: NewTask): Promise<"saved" | "updated"> {
  const title = t.title.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!title) throw new Error("A task needs a title");
  const priority = PRIORITIES.includes(t.priority) ? t.priority : "NORMAL";
  const data = { title, details: t.details.slice(0, 4000), priority, by: t.by.slice(0, 120), runId: t.runId ?? null, kind: t.kind ?? "TASK", leadId: t.leadId ?? null };
  const open = await db.humanTask.findMany({ where: { projectId, status: "OPEN" }, select: { id: true, title: true } });
  const found = open.find((o) => same(o.title, title));
  if (found) {
    await db.humanTask.update({ where: { id: found.id }, data });
    return "updated";
  }
  if (open.length >= 200) throw new Error("The human task list is full (200 open). Do not add more.");
  await db.humanTask.create({ data: { projectId, ...data } });
  return "saved";
}

/** Called when any run ends: a client project always comes back to the Chairman as a task. */
export async function afterClientRun(projectId: string, runId: string, brief: string, ok: boolean, result: string) {
  const m = brief.match(/^CLIENT PROJECT "([^"]*)" \((clients\/[\w-]+)\)/);
  if (!m) return;
  const [, client, folder] = m;
  await saveHumanTask(projectId, {
    title: ok ? `Review and deliver: ${client}` : `Client project stopped: ${client}`,
    details: ok
      ? `The team finished working. Check ${folder}/handover.md, test the work, then deliver it to the client (draft message: ${folder}/delivery-email.md).\n\nTeam report:\n${result.slice(0, 2500)}`
      : `The team could not finish. Fix the cause, then tell the CEO: "Continue the client project in ${folder}/".\n\nReason: ${result.slice(0, 1000)}`,
    priority: "HIGH",
    by: "CEO",
    runId,
  });
}
