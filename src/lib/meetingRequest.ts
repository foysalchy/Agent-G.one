import { db } from "./db";
import { saveHumanTask } from "./humanTasks";

/** A client wants to talk: put it on the Chairman's list with everything needed for the meeting. */
export async function requestMeeting(projectId: string, by: string, runId: string, input: Record<string, unknown>) {
  const text = (k: string, max = 1500) => String(input[k] ?? "").trim().slice(0, max);
  const leadId = text("leadId", 100);
  const email = text("email", 200).toLowerCase();
  const lead = leadId
    ? await db.lead.findFirst({ where: { id: leadId, projectId } })
    : email
      ? await db.lead.findFirst({ where: { projectId, email } })
      : null;
  if (!lead) return "Error: unknown lead. Save the business with save_lead first, then call meeting_request with its leadId.";
  const mails = await db.emailLog.findMany({ where: { projectId, leadId: lead.id }, orderBy: { createdAt: "desc" }, take: 3 });
  const details = [
    `Client: ${lead.name}${lead.contactName ? ` (${lead.contactName})` : ""}`,
    `Contact: ${[lead.email, lead.phone, lead.website].filter(Boolean).join(" · ") || "(none saved)"}`,
    `Wants: ${text("wants") || "(not said)"}`,
    `Suggested time: ${text("when", 300) || "(not said)"}`,
    text("summary") && `\nSo far: ${text("summary")}`,
    mails.length && `\nLast messages:\n${mails.reverse().map((m) => `${m.direction === "OUT" ? "Us" : "Client"}: ${m.subject}\n${m.body.slice(0, 500)}`).join("\n---\n")}`,
    "\nConfirm the time with the client yourself. After the meeting press “Meeting done → give project to CEO”.",
  ].filter(Boolean).join("\n");
  const how = await saveHumanTask(projectId, { title: `Meeting with ${lead.name}`, details, priority: "HIGH", by, runId, kind: "MEETING", leadId: lead.id });
  if (!["WON", "DO_NOT_CONTACT"].includes(lead.status)) await db.lead.update({ where: { id: lead.id }, data: { status: "MEETING" } });
  return `Meeting task ${how}. You may reply once to say the time will be confirmed shortly. Do not confirm a time or agree on price or scope yourself.`;
}
