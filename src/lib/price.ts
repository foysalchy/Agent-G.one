import { db } from "./db";
import { saveHumanTask } from "./humanTasks";
import { startOrQueue } from "./startOrQueue";

const AMOUNT = /(?:[$£€৳₹]|\b(?:usd|bdt|cad|aud|gbp|eur|tk)\b\.?)\s*\d[\d,]*(?:\.\d+)?k?\b|\b\d[\d,]*(?:\.\d+)?k?\s*(?:[$£€৳₹]|(?:usd|bdt|cad|aud|gbp|eur|tk|taka|dollars?|pounds?|euros?)\b)|\b\d{2}[\d,]*\s*(?:\/|per\s+)(?:month|mo|hour|hr|page|year)\b/gi;

const value = (s: string) => {
  const m = s.match(/(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/i);
  return m ? Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1) : NaN;
};

/** Money amounts written in a text. */
export const amountsIn = (text: string) => text.match(AMOUNT) ?? [];

/** A price may only reach a client if the Chairman gave it for that very lead. Returns the amounts that may not. */
export async function unapprovedPrices(projectId: string, leadId: string, text: string) {
  const found = amountsIn(text);
  if (!found.length) return [];
  const given = await db.humanTask.findMany({ where: { projectId, leadId, kind: "PRICE", answer: { not: "" } }, select: { answer: true } });
  const allowed = new Set(given.flatMap((t) => (t.answer.match(/\d[\d,]*(?:\.\d+)?\s*(?:k\b)?/gi) ?? []).map(value)));
  return found.filter((a) => !allowed.has(value(a)));
}

/** A client asks what it costs: only the Chairman may name a price. */
export async function requestPrice(projectId: string, by: string, runId: string, input: Record<string, unknown>) {
  const text = (k: string, max = 1500) => String(input[k] ?? "").trim().slice(0, max);
  const leadId = text("leadId", 100);
  const email = text("email", 200).toLowerCase();
  const lead = leadId ? await db.lead.findFirst({ where: { id: leadId, projectId } }) : email ? await db.lead.findFirst({ where: { projectId, email } }) : null;
  if (!lead) return "Error: unknown lead. Save the business with save_lead first, then call price_request with its leadId.";
  const mails = await db.emailLog.findMany({ where: { projectId, leadId: lead.id }, orderBy: { createdAt: "desc" }, take: 3 });
  const details = [
    `Client: ${lead.name}${lead.contactName ? ` (${lead.contactName})` : ""}`,
    `Contact: ${[lead.email, lead.phone, lead.website].filter(Boolean).join(" · ") || "(none saved)"}`,
    `Asks: ${text("wants") || "(not said)"}`,
    `\nTeam analysis:\n${text("analysis", 2000) || "(none)"}`,
    mails.length && `\nLast messages:\n${mails.reverse().map((m) => `${m.direction === "OUT" ? "Us" : "Client"}: ${m.subject}\n${m.body.slice(0, 500)}`).join("\n---\n")}`,
  ].filter(Boolean).join("\n");
  const how = await saveHumanTask(projectId, { title: `Price for ${lead.name}`, details, priority: "HIGH", by, runId, kind: "PRICE", leadId: lead.id });
  return `Price task ${how}. You may reply once, without any figure, that we are looking at their site and will send the price shortly.`;
}

/** The Chairman has named the price: the team sends it to the client. */
export async function answerPrice(projectId: string, taskId: string, answer: string) {
  const task = await db.humanTask.findFirst({ where: { id: taskId, projectId, kind: "PRICE", status: "OPEN" } });
  if (!task) return null;
  const lead = task.leadId ? await db.lead.findFirst({ where: { id: task.leadId, projectId } }) : null;
  if (!lead) return null;
  await db.humanTask.update({ where: { id: task.id }, data: { answer, status: "DONE", doneAt: new Date() } });
  // whoever the team picks may send the quote: an old owner (e.g. the inbox reader) must not hold it back
  await db.lead.update({ where: { id: lead.id }, data: { ownerAgent: "" } });
  const brief =
    `PRICE APPROVED by the Chairman for ${lead.name} (leadId ${lead.id}, ${lead.email}). ` +
    "One person on the sales team writes the mail. " +
    `Read get_thread for this lead, then send exactly ONE reply with send_email that answers their question with the price and scope below. Use only these figures: no other price, discount or promise. Write to nobody else.\n\nWhat the team had noted:\n${task.details.slice(0, 1500)}\n\nThe Chairman's price and notes:\n${answer}`;
  return startOrQueue(projectId, `price ${task.id}`, `PRICE APPROVED: send the quote to ${lead.name}`, brief, true);
}
