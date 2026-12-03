import { db } from "./db";
import { startOrQueue, type CycleStart } from "./startOrQueue";
import { ensureTeams, PACKS } from "./autopilot";
import { exportHistory } from "./searchExport";

// What happens after the weekly Search Console upload: the CEO starts the SEO cycle on its own.

const QUEUED = "Search Console report (waiting for the team)";

async function brief(projectId: string) {
  const [history, project, open, done] = await Promise.all([
    exportHistory(projectId),
    db.project.findUniqueOrThrow({ where: { id: projectId }, select: { dailyClickTarget: true } }),
    db.humanTask.findMany({ where: { projectId, status: "OPEN" }, orderBy: { createdAt: "desc" }, take: 30, select: { title: true } }),
    db.humanTask.findMany({ where: { projectId, status: "DONE" }, orderBy: { doneAt: "desc" }, take: 10, select: { title: true } }),
  ]);
  const [now, before] = history;
  if (!now) throw new Error("Upload a Search Console report first");
  const list = (t: { title: string }[]) => t.map((x) => `- ${x.title}`).join("\n") || "- (none)";
  return {
    folder: now.folder,
    text:
      `WEEKLY SEARCH CONSOLE CYCLE. New report: ${now.folder}/summary.md. ` +
      (before ? `Previous report: ${before.folder}/summary.md; compare the two and say what improved and what dropped. ` : "This is the first report: it is the starting point to compare with later. ") +
      (project.dailyClickTarget ? `The Chairman's target is ${project.dailyClickTarget} Google clicks a day within about 6 months (a target to work towards, never promise it). ` : "") +
      (now.clicksPerDay !== null ? `This report averages ${now.clicksPerDay} clicks a day. ` : "") +
      "The CEO gives this to the SEO team. " +
      "1) Pick the most valuable actions: keywords on position 5 to 20, pages seen often but rarely clicked, missing pages and content, product pages that should appear in Google and AI answers (clear titles, descriptions, FAQs, structured data). " +
      "2) Do everything the team can do itself: write the new titles, descriptions and articles, and apply them to the website only through the website access the Chairman granted, asking for approval first. Never change prices, checkout or payment. " +
      "3) Check the main pages for technical problems. Everything the team cannot do itself (code, theme, speed, server, redirects, sitemap, requesting indexing in Search Console, missing access, product photos or stock) must be saved with human_task: the page address, what is wrong and how to fix it. " +
      "4) Add a dated section with real numbers, work done and next week's plan to reports/seo-progress.md.\n\n" +
      `Tasks already waiting for the Chairman (do not add them again):\n${list(open)}\n\nRecently marked done (check them; add a task again only if the problem is still there):\n${list(done)}`,
  };
}

export async function startWeeklyCycle(projectId: string): Promise<CycleStart> {
  try {
    const seo = PACKS.find((p) => p.id === "seo-content")!;
    await ensureTeams(projectId, seo.teams);
    const b = await brief(projectId);
    return await startOrQueue(projectId, QUEUED, `Weekly Search Console cycle (${b.folder.split("/").at(-1)})`, b.text);
  } catch (e) {
    return { state: "failed", error: e instanceof Error ? e.message : "Could not start the team" };
  }
}
