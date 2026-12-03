"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useRef } from "react";
import { api } from "@/lib/client";
import Icon, { type IconName } from "./Icon";
import ProjectHome, { RunList } from "./ProjectHome";
import { type AgentLite } from "./OrgChart";
import AgentWorkspace from "./AgentWorkspace";
import { STATUS, useTeamStatus, type Status } from "./useTeamStatus";
import ProjectSettings from "./ProjectSettings";
import TeamChat from "./TeamChat";
import Integrations from "./Integrations";
import Leads from "./Leads";
import Schedules from "./Schedules";
import AdsManager from "./AdsManager";
import AccessVault from "./AccessVault";
import SearchConsoleConnect from "./SearchConsoleConnect";
import SearchConsoleUpload from "./SearchConsoleUpload";
import HumanTasks from "./HumanTasks";
import CompanyProfile from "./CompanyProfile";
import SetupGuide, { type Guide } from "./SetupGuide";
import BulkModel from "./BulkModel";
import WorkStatus from "./WorkStatus";
import ProjectName from "./ProjectName";
import GuideChat from "./GuideChat";
import FlowCard from "./FlowCard";
import FilesPanel from "./FilesPanel";
import CodeEditor from "./CodeEditor";
import CreativePanel from "./CreativePanel";
import MeetingsPanel from "./MeetingsPanel";
import AiModels from "./AiModels";
import Autopilot from "./Autopilot";
import ModelPicker, { suggestFor, type AiInfo } from "./ModelPicker";
import TeamRoster from "./TeamRoster";
import Timeline from "./Timeline";

type Agent = AgentLite & { persona: string; systemPrompt: string; model: string };
type Tab = "setup" | "company" | "report" | "tasks" | "agents" | "activity" | "chat" | "meetings" | "creative" | "team" | "code" | "files" | "sales" | "ads" | "ai" | "access" | "integrations" | "automation" | "audit";
const TABS: Tab[] = ["setup", "company", "report", "tasks", "agents", "activity", "chat", "meetings", "creative", "team", "code", "files", "sales", "ads", "ai", "access", "integrations", "automation", "audit"];
type Role = { id: string; group: string; name: string; role: string; prompt: string };
type TeamInfo = { id: string; name: string; description: string; size: number; members: { key: string; name: string; role: string }[] };
type Run = { id: string; goal: string; status: string; createdAt: string };

const input = "w-full rounded-lg border border-line px-3.5 py-2.5 text-sm";
const SETTINGS: Tab[] = ["ai", "integrations", "access", "automation", "audit"];
const btn = "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900";

function Card({ children }: { children: React.ReactNode }) {
  return <div className="space-y-6">{children}</div>;
}

export default function ProjectView({
  project, canEdit, canManage,
}: { project: { id: string; name: string; description: string }; canEdit: boolean; canManage: boolean }) {
  const router = useRouter();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("agents");
  const [addUnder, setAddUnder] = useState("");
  const [pending, setPending] = useState(0);
  const [todo, setTodo] = useState(0);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [autoPack, setAutoPack] = useState("");
  const [schedVersion, setSchedVersion] = useState(0);

  // remember the section in the URL (#team) so refresh/back/share keep it
  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (TABS.includes(h)) setTab(h);
  }, []);
  // an unfinished project opens on its setup guide; the list is refreshed on every section change
  const firstGuide = useRef(true);
  useEffect(() => {
    api<Guide>(`/api/projects/${project.id}/setup`)
      .then((g) => {
        setGuide(g);
        if (firstGuide.current && g.left > 0 && !window.location.hash) setTab("setup");
        firstGuide.current = false;
      })
      .catch(() => {});
  }, [project.id, tab]);
  const go = (t: Tab) => {
    if (t !== "automation") setAutoPack("");
    firstGuide.current = false;
    setTab(t);
    window.history.replaceState(null, "", `#${t}`);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const poll = () => api<{ status: string }[]>(`/api/projects/${project.id}/approvals`).then((a) => setPending(a.filter((x) => x.status === "PENDING").length)).catch(() => {});
    const tasks = () => api<{ status: string }[]>(`/api/projects/${project.id}/tasks`).then((a) => setTodo(a.filter((x) => x.status === "OPEN").length)).catch(() => {});
    const all = () => { poll(); tasks(); };
    all();
    const t = setInterval(all, 5000);
    return () => clearInterval(t);
  }, [project.id]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [teams, setTeams] = useState<TeamInfo[]>([]);
  const [preset, setPreset] = useState("");
  const [teamMsg, setTeamMsg] = useState("");
  const [ai, setAi] = useState<AiInfo | null>(null);
  const [teamSel, setTeamSel] = useState("");
  const [teamModels, setTeamModels] = useState<Record<string, string>>({});
  const [agentModel, setAgentModel] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [open, setOpen] = useState<{ path: string; content: string } | null>(null);

  const load = () => {
    api<Agent[]>(`/api/projects/${project.id}/agents`).then(setAgents).catch((e) => setError(e.message)).finally(() => setLoading(false));
    api<Run[]>(`/api/projects/${project.id}/runs`).then(setRuns).catch((e) => setError(e.message));
    api<{ files: string[] }>(`/api/projects/${project.id}/files`).then((r) => setFiles(r.files)).catch(() => {});
  };
  useEffect(load, [project.id]);
  useEffect(() => {
    api<AiInfo>(`/api/projects/${project.id}/ai`).then((a) => { setAi(a); setAgentModel((m) => m || a.defaultModel); }).catch(() => {});
  }, [project.id, tab]);
  useEffect(() => {
    api<{ roles: Role[]; teams: TeamInfo[] }>("/api/library").then((l) => { setRoles(l.roles); setTeams(l.teams); }).catch(() => {});
  }, []);

  async function moveAgent(agentId: string, parentId: string) {
    setError("");
    try {
      await api(`/api/agents/${agentId}`, "PATCH", { parentId });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not move");
      window.scrollTo({ top: 0 });
    }
  }

  async function addTeam(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setTeamMsg("");
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const members = teams.find((t) => t.id === f.teamId)?.members ?? [];
    const models = Object.fromEntries(members.map((m) => [m.key, teamModels[m.key] || ai?.defaultModel || ""]).filter(([, v]) => v));
    try {
      const r = await api<{ added: number }>(`/api/projects/${project.id}/teams`, "POST", { teamId: f.teamId, parentId: f.parentId, models });
      setTeamMsg(`Added ${r.added} agents`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  async function start(goal: string) {
    setError("");
    setBusy(true);
    try {
      const run = await api<{ id: string }>(`/api/projects/${project.id}/runs`, "POST", { goal });
      router.push(`/runs/${run.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setBusy(false);
      window.scrollTo({ top: 0 });
    }
  }

  async function addAgent(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    try {
      await api(`/api/projects/${project.id}/agents`, "POST", { ...f, parentId: f.parentId || null, model: agentModel || undefined });
      form.reset();
      setPreset("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  const live = useTeamStatus(project.id, agents);
  const openAdd = (parentId?: string) => {
    setAddUnder(parentId ?? "");
    go("team");
  };

  const sections: { group: string; items: { id: Tab; label: string; icon: IconName; badge?: number }[] }[] = [
    { group: "", items: [
      { id: "setup", label: "Setup guide", icon: "check", badge: guide?.left },
      { id: "agents", label: "Agents", icon: "team" },
      { id: "activity", label: "Home", icon: "home", badge: pending },
      { id: "report", label: "Weekly report", icon: "upload" },
      { id: "tasks", label: "My tasks", icon: "check", badge: todo },
      { id: "chat", label: "Chat", icon: "chat" },
      { id: "meetings", label: "Meetings", icon: "meeting" },
      { id: "team", label: "Team setup", icon: "plus" },
    ] },
    { group: "Work", items: [
      { id: "creative", label: "Creative studio", icon: "sparkle" },
      { id: "files", label: "Files", icon: "folder" },
      { id: "code", label: "Code editor", icon: "code" },
    ] },
    { group: "Grow", items: [
      { id: "sales", label: "Sales & leads", icon: "mail" },
      { id: "ads", label: "Facebook Ads", icon: "target" },
    ] },
    { group: "Setup", items: [{ id: "company", label: "Company profile", icon: "folder" }, { id: "ai", label: "Settings", icon: "settings" }] },
  ];
  const settingsTabs: [Tab, string][] = [
    ["ai", "AI models"],
    ...(canManage ? [["integrations", "Connections"] as [Tab, string]] : []),
    ["access", "Website access"],
    ["automation", "Automation"],
    ["audit", "History"],
  ];
  const inSettings = SETTINGS.includes(tab);
  const people = [...agents].sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId));

  return (
    <div className="flex w-full flex-1 flex-col md:flex-row">
      <aside className="border-line bg-sidebar md:sticky md:top-[53px] md:h-[calc(100vh-53px)] md:w-56 md:shrink-0 md:overflow-y-auto md:border-r">
        <div className="px-4 pt-4 md:px-4">
          <Link href="/" className="text-xs text-zinc-500 hover:text-accent">← All projects</Link>
          <ProjectName projectId={project.id} initial={project.name} canManage={canManage} />
          <p className="text-xs text-zinc-500">{agents.length} people in the team</p>
        </div>
        <nav aria-label="Project sections" className="no-scrollbar flex gap-1 overflow-x-auto px-3 py-3 md:flex-col md:gap-4">
          {sections.map((g) => (
            <div key={g.group || "main"} className="flex gap-1 md:flex-col md:gap-0.5">
              {g.group && <div className="hidden px-3 pb-1 text-xs font-medium text-zinc-400 md:block">{g.group}</div>}
              {g.items.map((it) => {
                const on = it.label === "Settings" ? inSettings : tab === it.id;
                return (
                  <button
                    key={it.id}
                    onClick={() => go(it.id)}
                    aria-current={on ? "page" : undefined}
                    className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-left text-sm ${on ? "bg-surface font-semibold shadow-sm" : "text-zinc-600 hover:bg-surface dark:text-zinc-400"}`}
                  >
                    <Icon name={it.icon} className={`h-[18px] w-[18px] ${on ? "text-accent" : "text-zinc-400"}`} />
                    <span className="flex-1">{it.label}</span>
                    {!!it.badge && <span className="rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">{it.badge}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="hidden border-t border-line px-4 py-4 md:block">
          <div className="mb-2 text-xs font-medium text-zinc-400">Status</div>
          <ul className="space-y-1.5 text-sm text-zinc-500">
            {(Object.keys(STATUS) as Status[]).map((k) => (
              <li key={k} className="flex items-center gap-2.5">
                <span className={`h-2 w-2 rounded-full ${STATUS[k].dot}`} />
                <span className="flex-1">{STATUS[k].label}</span>
                <span className="tabular-nums">{live.counts[k]}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {tab === "agents" && (
        <main className="flex min-w-0 flex-1 flex-col">
          <WorkStatus projectId={project.id} canEdit={canEdit} onChanged={load} className="border-b" />
          {pending > 0 && (
            <button onClick={() => go("activity")} className="flex w-full items-center justify-between bg-accent-soft px-4 py-2 text-sm font-medium">
              <span>{pending} action{pending > 1 ? "s are" : " is"} waiting for your approval</span>
              <span className="text-accent">Review →</span>
            </button>
          )}
          {error && <p className="bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}
          <AgentWorkspace projectId={project.id} name={project.name} agents={agents} loading={loading} team={live} canEdit={canEdit} ai={ai} onChanged={load} onMove={canEdit ? moveAgent : undefined} onAdd={openAdd} onOpenEditor={() => go("code")} />
        </main>
      )}

      <main hidden={tab === "agents"} className="min-w-0 flex-1 px-4 py-6 sm:px-8">
        <div className="mx-auto w-full max-w-5xl">
          {tab !== "agents" && <WorkStatus projectId={project.id} canEdit={canEdit} onChanged={load} className="mb-4 rounded-xl border" />}
          {pending > 0 && tab !== "activity" && tab !== "agents" && (
            <button onClick={() => go("activity")} className="mb-4 flex w-full items-center justify-between rounded-xl bg-accent-soft px-4 py-2.5 text-sm font-medium">
              <span>{pending} action{pending > 1 ? "s are" : " is"} waiting for your approval</span>
              <span className="text-accent">Review →</span>
            </button>
          )}
          {error && <p className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

          {inSettings && (
            <div className="mb-5">
              <h2 className="mb-3 text-2xl">Settings</h2>
              <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line" role="tablist">
                {settingsTabs.map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={tab === id} onClick={() => go(id)} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === id ? "border-accent font-semibold" : "border-transparent text-zinc-500 hover:text-foreground"}`}>{label}</button>
                ))}
              </div>
            </div>
          )}

          {tab === "activity" && (
            <ProjectHome projectId={project.id} canEdit={canEdit} canManage={canManage} people={people} runs={runs} busy={busy} ai={ai} filter={filter} onFilter={setFilter} onStart={start} onGo={go} />
          )}

          {tab === "report" && <SearchConsoleUpload projectId={project.id} canEdit={canEdit} onStarted={load} onTasks={() => go("tasks")} />}
          {tab === "setup" && <SetupGuide guide={guide} canManage={canManage} onGo={(t, pack) => { go(t as Tab); if (pack) setAutoPack(pack); }} />}
          {tab === "company" && <CompanyProfile projectId={project.id} canEdit={canEdit} />}
          {tab === "tasks" && <HumanTasks projectId={project.id} canEdit={canEdit} />}

          {tab === "chat" && (
            <Card>
              <TeamChat projectId={project.id} canEdit={canEdit} />
              <section className="rounded-lg border border-line">
                <h2 className="mb-2 text-base">All tasks</h2>
                {runs.length === 0 ? <p className="text-sm text-zinc-500">No tasks yet. Start one from Home or from this chat.</p> : <RunList runs={runs} />}
              </section>
            </Card>
          )}

          {tab === "creative" && <CreativePanel projectId={project.id} canEdit={canEdit} />}

          {tab === "meetings" && <MeetingsPanel projectId={project.id} people={agents} canEdit={canEdit} />}

          {tab === "team" && (
            <Card>
              {canEdit && ai && agents.length > 0 && <BulkModel projectId={project.id} people={agents} ai={ai} onChanged={load} />}
              <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-medium">Team setup</h2>
                  <button onClick={() => go("agents")} className="text-sm font-medium text-accent">See the agent tree →</button>
                </div>
                <TeamRoster projectId={project.id} ai={ai} people={agents} canEdit={canEdit} onFilter={(id) => { setFilter(id); go("activity"); }} onChanged={load} />
              </section>
              {canEdit && (
                <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
                  <h2 className="mb-3 font-medium">Add people</h2>
                  <div className="grid gap-6 md:grid-cols-2">
                    <form onSubmit={addTeam} className="space-y-2">
                      <h3 className="text-sm font-medium">A built-in team</h3>
                      <select name="teamId" required className={input} value={teamSel} onChange={(e) => { setTeamSel(e.target.value); setTeamModels({}); }}>
                        <option value="" disabled>Choose a team…</option>
                        {teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.size})</option>)}
                      </select>
                      <select name="parentId" required className={input} defaultValue={agents.find((a) => !a.parentId)?.id ?? ""}>
                        {agents.map((a) => <option key={a.id} value={a.id}>Under {a.persona || a.name} ({a.name})</option>)}
                      </select>
                      {ai && teamSel && (
                        <div className="rounded-md border border-zinc-200 p-2 dark:border-zinc-800">
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <span className="font-medium">Which AI does each role use?</span>
                            <button type="button" onClick={() => setTeamModels(Object.fromEntries((teams.find((t) => t.id === teamSel)?.members ?? []).map((m) => [m.key, suggestFor(m.role, ai)])))} className="underline">Smart mix (cheap AI for research/SEO/content)</button>
                          </div>
                          <ul className="space-y-1">
                            {(teams.find((t) => t.id === teamSel)?.members ?? []).map((m) => (
                              <li key={m.key} className="flex flex-wrap items-center justify-between gap-1 text-xs">
                                <span className="min-w-28">{m.name}</span>
                                <ModelPicker compact ai={ai} value={teamModels[m.key] ?? ai.defaultModel} onChange={(v) => setTeamModels((c) => ({ ...c, [m.key]: v }))} />
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <p className="text-xs text-zinc-500">The whole department (head + members) is added under that person. You can add several teams to one CEO. Add AI keys in the AI models section first.</p>
                      <button className={btn}>Add team</button>
                      {teamMsg && <span className="ml-2 text-sm text-emerald-700">{teamMsg}</span>}
                    </form>
                    <form onSubmit={addAgent} className="space-y-2">
                      <h3 className="text-sm font-medium">A single agent</h3>
                      <select value={preset} onChange={(e) => setPreset(e.target.value)} className={input}>
                        <option value="">Custom agent…</option>
                        {[...new Set(roles.map((r) => r.group))].map((g) => (
                          <optgroup key={g} label={g}>
                            {roles.filter((r) => r.group === g).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </optgroup>
                        ))}
                      </select>
                      <input key={"n" + preset} name="name" defaultValue={roles.find((r) => r.id === preset)?.name ?? ""} placeholder="Job title (e.g. Frontend Dev)" required className={input} />
                      <input key={"r" + preset} name="role" defaultValue={roles.find((r) => r.id === preset)?.role ?? ""} placeholder="Role" required className={input} />
                      <select key={"u" + addUnder + agents.length} name="parentId" className={input} defaultValue={addUnder || (agents.find((a) => !a.parentId)?.id ?? "")}>
                        {!agents.some((a) => !a.parentId) && <option value="">(top level – CEO)</option>}
                        {agents.map((a) => (
                          <option key={a.id} value={a.id}>Reports to {a.persona || a.name} ({a.name})</option>
                        ))}
                      </select>
                      {ai && <div><label className="mb-1 block text-xs font-medium">AI for this agent</label><ModelPicker ai={ai} value={agentModel || ai.defaultModel} onChange={setAgentModel} /></div>}
                      <textarea key={"p" + preset} name="systemPrompt" required rows={4} defaultValue={roles.find((r) => r.id === preset)?.prompt ?? ""} placeholder="Instructions for this agent" className={input} />
                      <button className={btn}>Add agent</button>
                    </form>
                  </div>
                </section>
              )}
            </Card>
          )}

          {tab === "code" && <CodeEditor projectId={project.id} canEdit={canEdit} />}

          {tab === "files" && (
            <FilesPanel
              projectId={project.id}
              files={files}
              canEdit={canEdit}
              onChanged={load}
              onOpen={(p) => api<{ path: string; content: string }>(`/api/projects/${project.id}/files?path=${encodeURIComponent(p)}`).then(setOpen).catch((e) => setError(e.message))}
            />
          )}

          {tab === "sales" && <Leads projectId={project.id} canEdit={canEdit} />}
          {tab === "ads" && <AdsManager projectId={project.id} canManage={canManage} />}
          {tab === "ai" && <AiModels projectId={project.id} canManage={canManage} />}
          {tab === "access" && (
            <Card>
              <SearchConsoleConnect projectId={project.id} canManage={canManage} />
              <AccessVault projectId={project.id} canManage={canManage} />
            </Card>
          )}
          {tab === "integrations" && canManage && <Integrations projectId={project.id} />}

          {tab === "automation" && (
            <Card>
              <FlowCard projectId={project.id} canManage={canManage} version={schedVersion} />
              <Autopilot initial={autoPack} projectId={project.id} canManage={canManage} onChanged={() => { setSchedVersion((v) => v + 1); load(); }} onConnect={() => go(canManage ? "integrations" : "ai")} />
              <ProjectSettings projectId={project.id} canManage={canManage} />
              <Schedules key={schedVersion} projectId={project.id} canManage={canManage} />
            </Card>
          )}

          {tab === "audit" && <Timeline projectId={project.id} />}
        </div>
      </main>

      {open && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/50 p-4" onClick={() => setOpen(null)}>
          <div className="max-h-[80vh] w-full max-w-3xl overflow-auto rounded-lg bg-white p-4 dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex justify-between text-sm font-medium">{open.path}<button onClick={() => setOpen(null)}>Close</button></div>
            <pre className="whitespace-pre-wrap break-words text-xs">{open.content}</pre>
          </div>
        </div>
      )}
      {canEdit && <GuideChat projectId={project.id} onGo={(t) => go(t as Tab)} />}
    </div>
  );
}
