import { db } from "./db";
import { saveAsset } from "./assets";
import { ensureTeams } from "./autopilot";
import { startOrQueue } from "./startOrQueue";

// After the meeting: the Chairman hands the client's project to the CEO, and gets a task back when the team is done.

const PREFIX = "CLIENT PROJECT";

export interface Handover {
  client: string;
  requirements: string;
  price: string;
  deadline: string;
  leadId?: string;
  taskId?: string;
}

export async function handOver(projectId: string, h: Handover, files: { name: string; data: Buffer }[]) {
  const lead = h.leadId ? await db.lead.findFirst({ where: { id: h.leadId, projectId } }) : null;
  const client = h.client.replace(/["\s]+/g, " ").trim().slice(0, 100);
  const slug = client.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "client";
  const folder = `clients/${slug}-${new Date().toISOString().slice(5, 19).replace(/\D/g, "")}`;

  // files first: if one is not allowed, nothing else happens
  for (const f of files) await saveAsset(projectId, f.name, f.data, folder);
  const brief =
    `# ${client}\n\n## What to build\n${h.requirements.trim()}\n\n## Agreed price\n${h.price.trim() || "(not given)"}\n\n## Deadline\n${h.deadline.trim() || "(not given)"}\n` +
    (lead ? `\n## Contact\n${[lead.contactName, lead.email, lead.phone, lead.website].filter(Boolean).join(" · ")}\n` : "");
  await saveAsset(projectId, "brief.md", Buffer.from(brief), folder);

  await ensureTeams(projectId, [{ teamId: "engineering", needsRole: /tech lead/i }]);
  if (lead && lead.status !== "DO_NOT_CONTACT") await db.lead.update({ where: { id: lead.id }, data: { status: "WON" } });
  if (h.taskId) await db.humanTask.updateMany({ where: { id: h.taskId, projectId }, data: { status: "DONE", doneAt: new Date() } });

  const goal =
    `${PREFIX} "${client}" (${folder}). The Chairman met the client and hands this project to you. ` +
    `Read ${folder}/brief.md and the other files in that folder. The CEO gives it to the engineering team: plan it, build it completely inside ${folder}/, have QA test it and fix what is found, ` +
    `then write ${folder}/handover.md (what was built, how to run it, what is missing) and a draft delivery message in ${folder}/delivery-email.md. ` +
    "Build only what the brief asks. Do not publish, deploy or email the client. Save anything you need from the Chairman with human_task.";
  const start = await startOrQueue(projectId, `client project ${folder.split("/")[1]}`, `Client project: ${client}`, goal, true);
  return { folder, start };
}

