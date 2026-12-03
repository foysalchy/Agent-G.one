import fs from "node:fs/promises";
import path from "node:path";
import { db } from "./db";
import { getSecrets } from "./secrets";
import { getAi, keyFor, PROVIDERS } from "./aikeys";
import { getCompany } from "./company";
import { PACKS } from "./autopilot";
import { exportHistory } from "./searchExport";

// "What do I do next?" for each project type: numbered steps that tick themselves off.

export interface Step {
  id: string;
  title: string;
  why: string;
  how: string[];
  tab: string;
  button: string;
  pack?: string;
  done: boolean;
  optional?: boolean;
  warning?: string;
}

export const TYPE_NAME: Record<string, string> = {
  "ai-company": "Software Company",
  "seo-ranking": "Website SEO Ranking",
  "dev-squad": "Website Development",
  "leads-sales": "Leads & Sales",
  dropshipping: "Shopify Dropshipping Store",
  "creative-studio": "Creative Studio",
  "personal-assistant": "Personal Assistant",
  "solo-ceo": "Project",
};

// projects made before the type was stored: recognise them by who is in the team
function guessType(roles: string) {
  if (/store manager|product researcher/i.test(roles)) return "dropshipping";
  if (/creative director/i.test(roles)) return "creative-studio";
  if (/personal assistant/i.test(roles)) return "personal-assistant";
  const sales = /lead researcher/i.test(roles);
  if (sales && /tech lead/i.test(roles)) return "ai-company";
  if (/seo/i.test(roles)) return "seo-ranking";
  if (sales) return "leads-sales";
  if (/developer|tech lead/i.test(roles)) return "dev-squad";
  return "solo-ceo";
}

export async function setupGuide(projectId: string) {
  const project = await db.project.findUniqueOrThrow({ where: { id: projectId }, select: { template: true, dailyClickTarget: true } });
  const [agents, s, ai, c, schedules, lastRun, doneRuns, reports, refs] = await Promise.all([
    db.agent.findMany({ where: { projectId }, select: { name: true, role: true } }),
    getSecrets(projectId),
    getAi(projectId),
    getCompany(projectId),
    db.schedule.findMany({ where: { projectId, enabled: true }, select: { name: true } }),
    db.run.findFirst({ where: { projectId }, orderBy: { createdAt: "desc" }, select: { status: true, result: true } }),
    db.run.count({ where: { projectId, status: "COMPLETED" } }),
    exportHistory(projectId, 1),
    fs.readdir(path.join(process.cwd(), "workspace", projectId, "references")).catch(() => [] as string[]),
  ]);
  const type = TYPE_NAME[project.template] ? project.template : guessType(agents.map((a) => `${a.name} ${a.role}`).join("|"));

  const hasKey = PROVIDERS.some((p) => !!keyFor(ai, p));
  const aiError = lastRun?.status === "FAILED" && /credit|billing|api.?key|quota|unauthor|authentication|\b40[123]\b|\b429\b/i.test(lastRun.result ?? "") ? (lastRun.result ?? "").slice(0, 220) : "";

  const aiStep: Step = {
    id: "ai", title: "Add an AI key", why: "The team cannot think or work without it.", tab: "ai", button: "Open AI models", done: hasKey && !aiError,
    how: ["Get an API key from Claude, OpenAI, Gemini or DeepSeek (a chat subscription is not an API key).", "Add some credit on that website.", "Paste the key in AI models and save."],
    warning: aiError ? `The last task failed because of the AI account: ${aiError}` : undefined,
  };
  const profile = (done: boolean, what: string): Step => ({
    id: "profile", title: "Fill the company profile", why: "Every agent works from these facts.", tab: "company", button: "Open Company profile", done,
    how: [what, "Press Save. You can upload your logo on the same page."],
  });
  const email = (optional = false): Step => ({
    id: "email", title: "Connect your email", why: "To send proposals and read replies.", tab: "integrations", button: "Open Connections", optional, done: !!(s.email?.smtp?.pass && s.email.imap),
    how: ["In Connections find Email.", "Fill SMTP (sending) and IMAP (reading) from your email provider. Gmail needs an “App password”, not your normal password.", "Write your name and a signature with your company address."],
  });
  const access = (optional: boolean): Step => ({
    id: "access", title: "Give website access", why: "So the team can make changes on your site, with your approval.", tab: "access", button: "Open Website access", optional, done: !!s.access?.length,
    how: ["Make a separate staff account for the team in your website admin.", "In Website access press Add access and fill the address and that login.", "Write the rules, for example: do not touch prices or checkout."],
  });
  const autopilot = (pack: string, optional = false): Step => {
    const p = PACKS.find((x) => x.id === pack)!;
    return {
      id: "autopilot", title: `Turn on 24/7 work: ${p.name}`, why: "The team then repeats the work by itself.", tab: "automation", button: "Open Automation", pack, optional,
      done: schedules.some((x) => p.jobs.some((j) => j.name === x.name)),
      how: ["Check the three boxes (they fill from your company profile).", "Keep “Saver speed” on at the start.", "Leave “Work without asking me” off until you trust the results.", "Press the button to turn it on. This server must stay running."],
    };
  };
  const firstTask = (example: string, optional = false): Step => ({
    id: "task", title: "Give the first task", why: "See your team work once.", tab: "activity", button: "Open Home", optional, done: doneRuns > 0,
    how: ["On Home write what you want in the big box and start it.", `Example: “${example}”`, "Press Approve when the team asks."],
  });
  const daily = "Every day: look at Home (approvals) and My tasks.";

  let steps: Step[];
  let after: string;
  if (type === "ai-company") {
    steps = [aiStep, profile(!!(c.name && c.services), "Write company name, website, services with prices, ideal clients and city."), email(), autopilot("full-company"), firstTask("Find 5 businesses in my city with a broken website and save them as leads.", true)];
    after = `${daily} When a client wants a meeting it appears in My tasks; after the meeting press “Meeting done → give project to CEO”.`;
  } else if (type === "leads-sales") {
    steps = [aiStep, profile(!!(c.name && c.services && c.clients), "Write company name, services with prices, ideal clients and city."), email(), autopilot("client-hunting")];
    after = `${daily} Follow your leads in Sales & leads. Meeting requests arrive in My tasks.`;
  } else if (type === "seo-ranking") {
    steps = [
      aiStep,
      profile(!!c.website, "Write your website link and what you sell."),
      access(true),
      { id: "report", title: "Upload your first Search Console report", why: "The CEO starts working from it.", tab: "report", button: "Open Weekly report", done: reports.length > 0, how: ["In Google Search Console open Performance and choose Last 3 months.", "Press Export → Download CSV.", "Drop the zip in Weekly report. The team starts by itself."] },
      { id: "target", title: "Set a traffic target", why: "To see progress week by week.", tab: "report", button: "Open Weekly report", optional: true, done: project.dailyClickTarget > 0, how: ["Write the Google clicks a day you are aiming for."] },
      autopilot("seo-content", true),
    ];
    after = "Every week: drop the new report (Last 7 days). Fix what appears in My tasks and press Mark done.";
  } else if (type === "dev-squad") {
    steps = [
      aiStep,
      profile(!!(c.website || c.about), "Write your website link, or describe what you want built."),
      access(true),
      { id: "github", title: "Connect GitHub", why: "To keep a copy of the code there.", tab: "integrations", button: "Open Connections", optional: true, done: !!s.github?.token, how: ["Create a GitHub token for one repository and paste it in Connections."] },
      firstTask("Build a one page website for my business with a contact form."),
      autopilot("web-dev", true),
    ];
    after = `${daily} The built files are in Files and Code editor.`;
  } else if (type === "dropshipping") {
    steps = [
      aiStep,
      profile(!!(c.name || c.about), "Write your store name, niche and the country you sell to."),
      { id: "shopify", title: "Connect your Shopify store", why: "So products can be added as drafts.", tab: "integrations", button: "Open Connections", done: !!s.shopify, how: ["In Shopify create a custom app and copy its Admin API token.", "Paste the store address and token in Connections."] },
      { id: "serp", title: "Connect product price data", why: "Real Amazon and Walmart prices.", tab: "integrations", button: "Open Connections", optional: true, done: !!s.serpKey, how: ["Get a SerpApi key (and a CJdropshipping key for supplier prices) and paste them in Connections."] },
      email(true),
      autopilot("dropshipping"),
    ];
    after = `${daily} Check product drafts in Shopify before publishing.`;
  } else if (type === "creative-studio") {
    steps = [
      aiStep,
      profile(!!(c.name || c.brand), "Write company name and how your brand should look and sound."),
      { id: "references", title: "Upload designs you like", why: "The team learns your style from them.", tab: "creative", button: "Open Creative studio", done: refs.length > 0, how: ["Drop your old designs, posts or videos in References."] },
      { id: "image", title: "Choose an image AI", why: "For realistic product pictures.", tab: "ai", button: "Open AI models", optional: true, done: !!ai.image, how: ["In AI models pick an image provider (needs an OpenAI or Gemini key)."] },
      firstTask("Make a Facebook post design for my new product."),
    ];
    after = "Finished designs and videos appear in Creative studio.";
  } else if (type === "personal-assistant") {
    const connected = !!s.google?.refreshToken;
    steps = [
      aiStep,
      { id: "google", title: "Connect Google", why: "For Gmail, Drive and Docs.", tab: "integrations", button: "Open Connections", done: connected, how: ["In Connections open Google, tick what the assistant may use and connect.", "You sign in on Google's own page; your password never comes here."] },
      firstTask("Summarise my important emails from the last 3 days and draft replies."),
    ];
    after = "Give tasks from Home or Chat. Drafts wait for you before anything is sent.";
  } else {
    steps = [aiStep, profile(!!c.name, "Write your company name and what you do."), firstTask("Make a plan for my goal and tell me what you need from me.")];
    after = daily;
  }
  const left = steps.filter((x) => !x.done && !x.optional).length;
  return { type, name: TYPE_NAME[type], steps, left, after };
}
