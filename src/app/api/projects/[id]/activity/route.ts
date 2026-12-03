import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";

type Item = {
  id: string;
  at: string;
  kind: string; // event type or EMAIL
  agentId: string | null;
  runId: string | null;
  text: string;
  detail?: string;
};

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);
const one = (s: string) => s.replace(/\s+/g, " ").trim();

function narrate(type: string, content: string): { text: string; detail?: string } | null {
  try {
    if (type === "CODE") return { text: `wrote ${JSON.parse(content).path}` };
    if (type === "BROWSE") {
      const j = JSON.parse(content);
      return { text: j.kind === "search" ? `searched: ${cut(String(j.title).replace(/^[^-]*- /, ""), 90)}` : `opened ${cut(String(j.url), 90)}`, detail: cut(String(j.text ?? ""), 600) };
    }
    if (type === "SHOT") {
      const j = JSON.parse(content);
      const n = (j.errors ?? []).length;
      return { text: `tested ${j.page} in a real browser, ${n ? `${n} problem${n > 1 ? "s" : ""} found` : "no problems"}`, detail: (j.errors ?? []).join("\n") || undefined };
    }
  } catch {
    return { text: type.toLowerCase() };
  }
  switch (type) {
    case "START": return { text: `picked up a task: ${cut(one(content), 180)}` };
    case "DELEGATE": return { text: `delegated ${cut(one(content.replace(/^→\s*/, "")), 180)}` };
    case "REPORT": return { text: "reported back to their manager", detail: cut(content, 600) };
    case "DONE": return { text: "finished their work" };
    case "THINK": return { text: cut(one(content), 240), detail: content.length > 240 ? cut(content, 1200) : undefined };
    case "MEETING": return { text: `called a meeting: ${content.split("::")[1] ?? ""}` };
    case "TOOL": return { text: cut(one(content), 200) };
    case "APPROVAL": return { text: cut(one(content), 200) };
    case "CRITICAL": return { text: cut(one(content), 220) };
    case "ERROR": return { text: `hit a problem: ${cut(one(content), 200)}` };
    default: return { text: cut(one(content), 200) };
  }
}

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/activity">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const q = new URL(req.url).searchParams;
  const agentId = q.get("agentId") || undefined;
  const thoughts = q.get("thoughts") === "1";
  const limit = Math.min(Number(q.get("limit")) || 120, 300);

  const events = await db.event.findMany({
    where: { run: { projectId: id }, ...(agentId ? { agentId } : {}), ...(thoughts ? {} : { type: { not: "THINK" } }) },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  const mails = await db.emailLog.findMany({
    where: { projectId: id },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  const agents = await db.agent.findMany({ where: { projectId: id }, select: { id: true, name: true, persona: true, role: true } });
  const byName = new Map(agents.map((a) => [a.name, a.id]));

  const items: Item[] = events.map((e) => {
    const n = narrate(e.type, e.content) ?? { text: e.type };
    return { id: e.id, at: e.createdAt.toISOString(), kind: e.type, agentId: e.agentId, runId: e.runId, ...n };
  });
  for (const m of mails) {
    const who = m.direction === "OUT" ? byName.get(m.agentName) ?? null : null;
    if (agentId && who !== agentId) continue;
    items.push({
      id: "m" + m.id,
      at: m.createdAt.toISOString(),
      kind: "EMAIL",
      agentId: who,
      runId: null,
      text: m.direction === "OUT" ? `emailed ${m.address}: "${cut(m.subject, 80)}"` : `received a reply from ${m.address}: "${cut(m.subject, 80)}"`,
      detail: cut(m.body, 600),
    });
  }
  items.sort((a, b) => (a.at < b.at ? 1 : -1));

  // who is working right now (START without DONE in running runs)
  const running = await db.run.findMany({ where: { projectId: id, status: "RUNNING" }, select: { id: true } });
  const live = new Map<string, { agentId: string; runId: string; task: string; since: string }>();
  if (running.length) {
    const evs = await db.event.findMany({ where: { runId: { in: running.map((r) => r.id) }, type: { in: ["START", "DONE"] }, agentId: { not: null } }, orderBy: { createdAt: "asc" } });
    for (const e of evs) {
      const key = `${e.runId}:${e.agentId}`;
      if (e.type === "START") live.set(key, { agentId: e.agentId!, runId: e.runId, task: cut(one(e.content), 160), since: e.createdAt.toISOString() });
      else live.delete(key);
    }
  }
  return Response.json({ items: items.slice(0, limit), working: [...live.values()] });
});
