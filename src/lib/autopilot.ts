import { db } from "./db";
import { getSecrets } from "./secrets";
import { getAi, keyFor, PROVIDERS, defaultModelOf } from "./aikeys";
import { expandTeam } from "./library";
import { addAgents } from "./teamBuilder";
import { getCompany, type Company } from "./company";
import { DEFAULT_PER_DAY } from "./affiliate";
import { DELIVERY_JOB, everyFor, firstStart, HUNT_JOB, offsetFor, REPLY_JOB } from "./dayPlan";

/** Ready-made "always on" packs: a team plus a set of recurring jobs. */
export interface PackInput {
  niche: string;
  location: string;
  offer: string;
  perDay?: number; // affiliate pack: new product pages a day
}

interface Job {
  name: string;
  every: number; // minutes
  startAfter: number; // minutes until the first run, so jobs do not pile up
  goal: (i: PackInput) => string;
}

export interface Pack {
  id: string;
  name: string;
  description: string;
  // each entry: if nobody in the project matches the role, that built-in team is added under the CEO
  teams: { teamId: string; needsRole: RegExp }[];
  fields: { niche: string; location: string; offer: string };
  needs: ("smtp" | "imap" | "shopify" | "serp" | "cj" | "tag" | "shop")[];
  jobs: Job[];
}

const only = (team: string) => `Only the ${team} works on this; do not involve other departments. Keep the final report short with real numbers.`;

export const PACKS: Pack[] = [
  {
    id: "full-company",
    name: "Run a software company",
    description: "The CEO runs the whole company: finds clients, sends proposals, answers replies, builds the work for won clients, markets the company and reports to you.",
    teams: [
      { teamId: "lead-gen-sales", needsRole: /lead researcher/i },
      { teamId: "engineering", needsRole: /tech lead/i },
      { teamId: "seo-content", needsRole: /seo specialist/i },
      { teamId: "marketing", needsRole: /marketing officer/i },
    ],
    fields: { niche: "Who are your ideal clients? (e.g. clinics, restaurants)", location: "Countries and cities", offer: "Services and prices (e.g. website $300-800, SEO $150/month)" },
    needs: ["smtp", "imap"],
    jobs: [
      { name: "Autopilot: company lead hunting", every: 360, startAfter: 0, goal: (i) => `COMPANY CYCLE - LEADS. Ideal clients: ${i.niche} in ${i.location}. Our services: ${i.offer}. CEO delegates only to the Head of Sales: the Lead Researcher and Website Auditor find up to 10 NEW prospects (no website, or a broken/outdated one verified with check_website), find contacts, save_lead and verify_email. No emails in this cycle.` },
      { name: "Autopilot: company proposals", every: 720, startAfter: 45, goal: (i) => `COMPANY CYCLE - PROPOSALS. Services and prices: ${i.offer}. CEO delegates only to the Head of Sales: Proposal Writer prepares short honest proposals from real findings; Outreach Specialist emails up to 10 verified leads that are still NEW (send_email) and sends due follow-ups. No prices in any mail; promise nothing outside the listed services. If email is not configured, save drafts to outreach/drafts.md.` },
      { name: "Autopilot: company inbox", every: 180, startAfter: 90, goal: (i) => `COMPANY CYCLE - INBOX. CEO delegates only to the Head of Sales: Inbox Manager reads new mail and triages; each lead owner answers their own replies using only our listed services (${i.offer}), never naming a price (use price_request). Mark a lead WON only when the client clearly says yes in writing. Never accept payment details, sign contracts, or give discounts: list those for the Chairman in reports/decisions.md. If there is nothing new, finish immediately.` },
      { name: "Autopilot: client delivery", every: 720, startAfter: 135, goal: () => "COMPANY CYCLE - DELIVERY. CEO calls list_files. Work only on client folders under clients/ that have a brief.md (written when the Chairman handed the project over) and no handover.md yet: the engineering team finishes what the brief asks inside that folder, QA checks it, and a handover.md plus a draft delivery email are saved there. For a WON lead with no brief, do not build anything: add a human_task asking the Chairman to meet the client and hand the project over. Do not publish to any live site. If nothing is waiting, finish immediately without delegating." },
      { name: "Autopilot: company marketing", every: 1440, startAfter: 180, goal: (i) => `COMPANY CYCLE - OUR OWN MARKETING. For ${i.offer} targeting ${i.niche} in ${i.location}. CEO delegates to the SEO Lead and the CMO in parallel: one useful article or case study draft and one week of social posts, saved under marketing/, not repeating what already exists. Publish nothing and spend no money.` },
      { name: "Autopilot: CEO weekly report", every: 10080, startAfter: 1440, goal: () => "COMPANY CYCLE - WEEKLY REPORT. The CEO alone reviews list_leads and the project folder and writes reports/company-weekly.md: real numbers (new leads, emailed, replied, won, lost), work delivered, problems, next week's plan, and the decisions needed from the Chairman. Never invent results. Do not delegate." },
    ],
  },
  {
    id: "client-hunting",
    name: "Leads & sales",
    description: "Finds businesses with no website or a broken/outdated one, saves them as leads with contacts, emails them and handles replies.",
    teams: [{ teamId: "lead-gen-sales", needsRole: /lead researcher/i }],
    fields: { niche: "Business types to target (e.g. dentists, restaurants, salons)", location: "City / country (e.g. Dhaka, Bangladesh)", offer: "What you sell (e.g. website redesign and SEO from $300)" },
    needs: ["smtp", "imap"],
    jobs: [
      {
        name: "Autopilot: find new leads",
        every: 360,
        startAfter: 0,
        goal: (i) => `LEAD HUNTING cycle. Target: ${i.niche} in ${i.location}. Our offer: ${i.offer}. The Lead Researcher first calls list_leads, then finds up to 10 NEW businesses that are not already saved (find_places, find_businesses_free, search_web), preferring good reviews but no website. For each: find_contacts, save_lead with the concrete opportunity, verify_email. Do not email anyone in this job. ${only("Lead Gen & Sales team")}`,
      },
      {
        name: "Autopilot: broken website finder",
        every: 720,
        startAfter: 30,
        goal: (i) => `BROKEN / OLD WEBSITE cycle for ${i.niche} in ${i.location}. The Website Auditor finds businesses that HAVE a website, runs check_website on up to 15 new ones, and for those that are BROKEN or OUTDATED saves a lead with the exact observed problems (never invented), finds the contact with find_contacts and verifies the email. Skip healthy sites and businesses already saved. Do not email anyone in this job. ${only("Lead Gen & Sales team")}`,
      },
      {
        name: "Autopilot: send proposals",
        every: 720,
        startAfter: 90,
        goal: (i) => `OUTREACH cycle. Our offer: ${i.offer}. The Outreach Specialist takes up to 10 leads with status NEW and a verified (or, if none, risky) email, writes one short personal email each that mentions only real findings from the lead's notes, and sends it with send_email. Also send due follow-ups (the system blocks early or excessive ones). If email is not configured, write the drafts to outreach/drafts.md instead and say so. ${only("Lead Gen & Sales team")}`,
      },
      {
        name: "Autopilot: answer replies",
        every: 180,
        startAfter: 150,
        goal: () => `REPLY cycle. The Inbox Manager reads new mail with read_inbox and updates lead statuses; each lead's owner then answers their own replies (get_thread, send_email). Honour STOP, ignore auto-replies, and list for the Chairman any reply that needs a price or meeting decision. If there is nothing new, finish immediately without further work. If the inbox is not configured, finish at once and say so. ${only("Lead Gen & Sales team")}`,
      },
      {
        name: "Autopilot: weekly pipeline report",
        every: 10080,
        startAfter: 1440,
        goal: () => `Weekly SALES REPORT. The Head of Sales uses list_leads and writes reports/sales-weekly.md: new leads, contacted, replies, won/lost, what worked, and what to change next week. No emails in this job. ${only("Lead Gen & Sales team")}`,
      },
    ],
  },
  {
    id: "amazon-affiliate",
    name: "Amazon affiliate",
    description: "Picks Amazon.com products, writes SEO pages and publishes them on your own shop with your affiliate tag. No prices, ratings or made-up reviews.",
    teams: [{ teamId: "amazon-affiliate", needsRole: /affiliate head/i }],
    fields: { niche: "Category or niche (e.g. home office gear)", location: "Amazon.com (United States)", offer: "Rules: what to prefer, what to avoid" },
    needs: ["serp", "tag", "shop"],
    jobs: [
      { name: "Autopilot: affiliate products", every: 1440, startAfter: 0, goal: (i) => `AFFILIATE PRODUCTS cycle on our own shop. Niche: ${i.niche}. Buyers: ${i.location}. Rules: ${i.offer}. Publish up to ${i.perDay ?? DEFAULT_PER_DAY} NEW products today. Affiliate Head: check affiliate_list, have the Product Researcher pick products, the SEO Planner choose the search phrase, the Copywriter write, and the Site Publisher publish and verify one at a time. ${only("Amazon Affiliate team")}` },
      { name: "Autopilot: affiliate buying guide", every: 4320, startAfter: 150, goal: (i) => `AFFILIATE BUYING GUIDE cycle. Niche: ${i.niche}. Buyers: ${i.location}. Rules: ${i.offer}. Write and publish ONE buying-guide article that compares 3 to 5 products (prefer ones already on our shop, see affiliate_list) and answers a real search question. Publish it as kind "article" only if the website access instructions say where articles go; otherwise add a human_task asking for that and finish. ${only("Amazon Affiliate team")}` },
      { name: "Autopilot: affiliate page check", every: 10080, startAfter: 300, goal: () => `AFFILIATE PAGE CHECK. The SEO Planner takes the published pages from affiliate_list, opens up to 15 with open_url and check_website, re-runs affiliate_verify on them, and saves reports/affiliate-seo.md with missing titles or descriptions, broken pages and what to improve. Things only a person can change go to human_task. Publish nothing. ${only("Amazon Affiliate team")}` },
      { name: "Autopilot: affiliate weekly report", every: 10080, startAfter: 1440, goal: () => `Weekly AFFILIATE REPORT. The Affiliate Head alone uses affiliate_list and writes reports/affiliate-weekly.md: pages published and verified, failures and why, what the Chairman must do. Never invent traffic or earnings. Publish nothing.` },
    ],
  },
  {
    id: "dropshipping",
    name: "Shopify store operations",
    description: "Daily order and support check, product research, SEO content and backlink outreach for your store.",
    teams: [{ teamId: "dropshipping", needsRole: /product researcher/i }],
    fields: { niche: "Store niche (e.g. pet products)", location: "Target country (e.g. USA)", offer: "Rules: price range, margin, what to avoid" },
    needs: ["shopify", "serp", "cj", "smtp", "imap"],
    jobs: [
      { name: "Autopilot: daily store check", every: 1440, startAfter: 0, goal: () => "DAILY STORE CHECK. Order Analyst: review shopify_orders and list what is unpaid, unfulfilled or late and what the Chairman must do. Customer Support: handle new customer messages if email is connected. Save reports/daily.md. Use only these two people." },
      { name: "Autopilot: product research", every: 4320, startAfter: 60, goal: (i) => `PRODUCT RESEARCH for a ${i.niche} store selling to ${i.location}. ${i.offer}. Read research/product-margins.csv first if it exists. Product Researcher shortlists 3 NEW candidates with sources and compares their Amazon and Walmart selling prices; Sourcing & Pricing Analyst finds the supplier cost and shipping and runs profit_check for each one. The report has a table: supplier cost, shipping, Amazon price, Walmart price, our price, profit, margin, verified or not. If one has a clear positive profit, the Copywriter writes the listing for the best one and the Store Manager adds it as a DRAFT product. Publish nothing.` },
      { name: "Autopilot: SEO and content", every: 4320, startAfter: 180, goal: (i) => `SEO cycle for a ${i.niche} store (${i.location}). Growth Lead: SEO Specialist fixes missing titles/descriptions on draft products, Content Writer writes one useful blog article as a draft. Publish nothing.` },
      { name: "Autopilot: backlink outreach", every: 10080, startAfter: 360, goal: (i) => `BACKLINK cycle for a ${i.niche} store (${i.location}). Link Building Specialist finds up to 10 genuine sites (blogs, directories, resource pages), saves them as leads with opportunity "backlink", and pitches up to 5 with one honest email each. No paid links or spam.` },
    ],
  },
  {
    id: "web-dev",
    name: "Website development",
    description: "Checks your website every day and builds one tested improvement every week. What needs a person goes to My tasks.",
    teams: [{ teamId: "engineering", needsRole: /tech lead/i }],
    fields: { niche: "What the website is for and what you want built", location: "Audience / language", offer: "Website address (https://…)" },
    needs: [],
    jobs: [
      { name: "Autopilot: website health check", every: 1440, startAfter: 0, goal: (i) => `WEBSITE HEALTH CHECK of ${i.offer}. The QA engineer checks the main pages with check_website and open_url for errors, broken links, mobile and speed problems, and writes reports/site-health.md. Every problem the team cannot fix itself is saved with human_task. Do not change the live website without approval. ${only("Engineering team")}` },
      { name: "Autopilot: weekly improvement", every: 10080, startAfter: 180, goal: (i) => `IMPROVEMENT CYCLE for ${i.offer} (${i.niche}, ${i.location}). The Tech Lead picks the most valuable improvement not yet built, the developers build it in the project folder, QA tests it and a handover note is written. Steps a person must do to put it live are saved with human_task. ${only("Engineering team")}` },
    ],
  },
  {
    id: "seo-content",
    name: "Website SEO ranking",
    description: "Weekly site audit, keyword plan and new articles for your website.",
    teams: [{ teamId: "seo-content", needsRole: /seo specialist/i }],
    fields: { niche: "What the website is about", location: "Target country / language", offer: "Website address (https://…)" },
    needs: [],
    jobs: [
      { name: "Autopilot: site audit", every: 10080, startAfter: 0, goal: (i) => `SITE AUDIT of ${i.offer} (${i.niche}, audience: ${i.location}). SEO Specialist audits with check_website and open_url, compares with the previous report in reports/, and lists the 10 most important fixes in reports/seo-audit.md. Use website access if granted; ask before changing the live site. ${only("SEO & Content team")}` },
      { name: "Autopilot: new articles", every: 4320, startAfter: 120, goal: (i) => `CONTENT cycle for ${i.offer} (${i.niche}, ${i.location}). Researcher picks 2 topics not already written (check list_files), Content Writer writes them as search-optimised articles in content/. ${only("SEO & Content team")}` },
    ],
  },
];

const NEED_LABEL = { smtp: "Email sending (SMTP)", imap: "Inbox reading (IMAP)", shopify: "Shopify store", serp: "Amazon search (SerpApi)", cj: "Supplier prices (CJdropshipping)", tag: "Amazon associate tag", shop: "Shop admin login with affiliate publishing ticked (Website access)" } as const;

// what the Chairman already wrote in the company profile, for the three autopilot boxes
function prefill(packId: string, c: Company) {
  if (packId === "amazon-affiliate") return { niche: "", location: "United States", offer: "" };
  const cut = (v: string, n: number) => v.replace(/\s+/g, " ").trim().slice(0, n);
  if (packId === "full-company" || packId === "client-hunting") return { niche: cut(c.clients, 300), location: cut(c.location, 200), offer: cut([c.services, c.website].filter(Boolean).join(" | "), 600) };
  if (packId === "seo-content" || packId === "web-dev") return { niche: cut(c.about, 300), location: cut(c.location, 200), offer: cut(c.website, 600) };
  return { niche: "", location: "", offer: "" };
}

// the start time now in force: when the pack's first job (lead hunting, if it has one) runs next
function anchor(p: Pack, on: { name: string; nextRunAt: Date }[]) {
  const first = p.jobs.find((j) => HUNT_JOB.test(j.name)) ?? p.jobs[0];
  return on.find((s) => s.name === first.name)?.nextRunAt ?? null;
}

/** Moves every switched-on autopilot job to follow one daily start time. Job instructions stay as they are. */
export async function retime(projectId: string, startAt: string) {
  const on = await db.schedule.findMany({ where: { projectId, enabled: true, name: { startsWith: "Autopilot: " } } });
  if (!on.length) throw new Error("Switch autopilot on first");
  const first = firstStart(startAt);
  const all = PACKS.flatMap((p) => p.jobs.map((j) => ({ job: j, jobs: p.jobs })));
  for (const s of on) {
    const known = all.find((x) => x.job.name === s.name);
    // reply checks only use AI when mail arrived, so they keep their own rhythm
    if (!known || REPLY_JOB.test(s.name)) continue;
    const every = HUNT_JOB.test(s.name) || DELIVERY_JOB.test(s.name) ? 1440 : Math.max(1, Math.round(s.intervalMinutes / 1440)) * 1440;
    let next = first + offsetFor(known.job, known.jobs) * 60_000;
    // a weekly or rarer job keeps roughly its day and only moves to the new time of day
    if (every >= 10080) while (next < s.nextRunAt.getTime() - 43_200_000) next += 86_400_000;
    await db.schedule.update({ where: { id: s.id }, data: { intervalMinutes: every, nextRunAt: new Date(next) } });
  }
}

export async function readiness(projectId: string) {
  const company = await getCompany(projectId);
  const [s, ai, agents] = await Promise.all([getSecrets(projectId), getAi(projectId), db.agent.findMany({ where: { projectId }, select: { role: true, name: true } })]);
  const have = { smtp: !!s.email?.smtp?.pass, imap: !!s.email?.imap, shopify: !!s.shopify, serp: !!s.serpKey, cj: !!s.cjKey, tag: !!s.amazonTag, shop: !!s.access?.some((a) => a.affiliate) };
  const schedules = await db.schedule.findMany({ where: { projectId, name: { startsWith: "Autopilot: " } } });
  return {
    flowOn: !s.flowOff,
    targets: s.targets ?? [],
    affiliate: {
      perDay: s.affiliatePerDay ?? DEFAULT_PER_DAY,
      items: await db.affiliateItem.findMany({ where: { projectId, status: { not: "FOUND" } }, orderBy: { updatedAt: "desc" }, take: 30, select: { id: true, kind: true, key: true, title: true, status: true, url: true, note: true } }),
    },
    aiKey: PROVIDERS.some((p) => !!keyFor(ai, p)),
    packs: PACKS.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      fields: p.fields,
      prefill: prefill(p.id, company),
      hasTeam: p.teams.every((t) => agents.some((a) => t.needsRole.test(`${a.name} ${a.role}`))),
      needs: p.needs.map((n) => ({ key: n, label: NEED_LABEL[n], ok: have[n] })),
      jobs: p.jobs.map((j) => ({ name: j.name, every: j.every, startAfter: j.startAfter })),
      startAt: anchor(p, schedules.filter((x) => x.enabled)),
      active: schedules.filter((x) => x.enabled && p.jobs.some((j) => j.name === x.name)).length,
    })),
  };
}

/** Adds, under the CEO, any of these teams that nobody in the project covers yet. */
export async function ensureTeams(projectId: string, teams: Pack["teams"]) {
  const agents = await db.agent.findMany({ where: { projectId } });
  let added = 0;
  const missing = teams.filter((t) => !agents.some((x) => t.needsRole.test(`${x.name} ${x.role}`)));
  if (!missing.length) return added;
  const ceo = agents.find((x) => !x.parentId);
  if (!ceo) throw new Error("This project needs a CEO before a team can be added");
  const ai = await getAi(projectId);
  await db.$transaction(
    async (tx) => {
      for (const m of missing) {
        const team = expandTeam(m.teamId);
        if (team) added += (await addAgents(tx, projectId, team.agents, ceo.id, { defaultModel: defaultModelOf(ai) })).length;
      }
    },
    { timeout: 60_000 },
  );
  return added;
}

/** Adds the team if needed and (re)creates the pack's recurring jobs. */
export async function startPack(projectId: string, packId: string, input: PackInput, opts: { saver: boolean; tokenCap: number; autoSend: boolean; startAt?: string }) {
  const pack = PACKS.find((p) => p.id === packId);
  if (!pack) throw new Error("Unknown autopilot pack");
  const added = await ensureTeams(projectId, pack.teams);
  const names = pack.jobs.map((j) => j.name);
  await db.schedule.deleteMany({ where: { projectId, name: { in: names } } });
  const first = firstStart(opts.startAt ?? new Date().toISOString());
  for (const j of pack.jobs) {
    // reply checks begin soon after switching on; everything else follows the daily start time
    const next = REPLY_JOB.test(j.name) ? Date.now() + j.startAfter * 60_000 : first + offsetFor(j, pack.jobs) * 60_000;
    await db.schedule.create({
      data: { projectId, name: j.name, goal: j.goal(input), intervalMinutes: everyFor(j, opts.saver), dailyTokenCap: opts.tokenCap, nextRunAt: new Date(next) },
    });
  }
  // publishing needs the team's browser
  if (packId === "amazon-affiliate") await db.project.update({ where: { id: projectId }, data: { browserEnabled: true } });
  if (opts.autoSend) await db.project.update({ where: { id: projectId }, data: { autoMode: true } });
  return { jobs: pack.jobs.length, addedAgents: added };
}

export async function stopPack(projectId: string, packId: string) {
  const pack = PACKS.find((p) => p.id === packId);
  if (!pack) throw new Error("Unknown autopilot pack");
  const r = await db.schedule.updateMany({ where: { projectId, name: { in: pack.jobs.map((j) => j.name) } }, data: { enabled: false } });
  return r.count;
}
