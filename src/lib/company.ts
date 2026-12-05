import { db } from "./db";

/** What every agent should know about the Chairman's company. */
export const COMPANY_FIELDS = ["name", "website", "about", "services", "brand", "clients", "location", "meetings", "promise"] as const;
export type Company = Record<(typeof COMPANY_FIELDS)[number], string>;

const LABEL: Company = {
  name: "Company name",
  website: "Website",
  about: "About the company",
  services: "Services and prices (prices are internal: never write them to a client)",
  brand: "Brand (tone, colours, style)",
  clients: "Ideal clients",
  location: "Our own office address (not where clients are searched)",
  meetings: "Meeting times or booking link",
  promise: "Promise to clients (may be stated in client mail exactly as written, never widened)",
};

export function parseCompany(json: string): Company {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(json || "{}") ?? {};
  } catch {
    /* empty profile */
  }
  return Object.fromEntries(COMPANY_FIELDS.map((k) => [k, typeof raw[k] === "string" ? (raw[k] as string) : ""])) as Company;
}

export async function getCompany(projectId: string) {
  const p = await db.project.findUnique({ where: { id: projectId }, select: { company: true } });
  return parseCompany(p?.company ?? "");
}

/** Block for the system prompt; empty when nothing was filled in. */
export async function companyPrompt(projectId: string) {
  const c = await getCompany(projectId);
  const lines = COMPANY_FIELDS.filter((k) => c[k].trim()).map((k) => `${LABEL[k]}: ${c[k].trim()}`);
  return lines.length ? `\nCOMPANY PROFILE (written by the Chairman; use these facts and never invent other prices, services or claims):\n${lines.join("\n")}\n` : "";
}
