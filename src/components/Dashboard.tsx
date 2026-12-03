"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import Avatar from "./Avatar";
import Icon from "./Icon";
import Overview from "./Overview";

type Workspace = { id: string; name: string; role: string };
type Project = { id: string; name: string; description: string; _count: { agents: number; runs: number } };
type Member = { id: string; name: string; email: string; role: string };
type Template = { id: string; name: string; description: string };

const input = "w-full rounded-lg border border-line px-3.5 py-2.5 text-sm";
const btn = "inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800";

const EMOJI: Record<string, string> = {
  "ai-company": "🚀", "seo-ranking": "🔎", "dev-squad": "👩‍💻", "leads-sales": "🎯", dropshipping: "🛍️", "creative-studio": "🎨", "personal-assistant": "🗂️",
};

export default function Dashboard({ user, templates }: { user: { name: string; email: string }; templates: Template[] }) {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [wsId, setWsId] = useState("");
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState(templates[0]?.id ?? "");
  const [busy, setBusy] = useState(false);

  const ws = workspaces.find((w) => w.id === wsId);
  const canManage = ws && (ws.role === "OWNER" || ws.role === "ADMIN");
  const canEdit = ws && ws.role !== "VIEWER";
  const showForm = !!canEdit && (creating || projects?.length === 0);

  const loadWorkspaces = useCallback(async (select?: string) => {
    const list = await api<Workspace[]>("/api/workspaces");
    setWorkspaces(list);
    setWsId((cur) => select ?? (list.some((w) => w.id === cur) ? cur : (list[0]?.id ?? "")));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadWorkspaces().catch((e) => setError(e.message));
  }, [loadWorkspaces]);

  useEffect(() => {
    if (!wsId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProjects(null);
    api<Project[]>(`/api/workspaces/${wsId}/projects`).then(setProjects).catch((e) => setError(e.message));
    api<Member[]>(`/api/workspaces/${wsId}/members`).then(setMembers).catch(() => setMembers([]));
  }, [wsId]);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Failed");

  async function newWorkspace() {
    const name = prompt("Name of the new workspace?");
    if (!name) return;
    try {
      const w = await api<Workspace>("/api/workspaces", "POST", { name });
      await loadWorkspaces(w.id);
    } catch (e) {
      fail(e);
    }
  }

  async function newProject(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const p = await api<{ id: string }>(`/api/workspaces/${wsId}/projects`, "POST", { ...f, template });
      router.push(`/projects/${p.id}#setup`);
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }

  async function deleteProject(p: Project) {
    if (!confirm(`Delete project "${p.name}" and ALL its data (agents, runs, chat, files)? This cannot be undone.`)) return;
    setError("");
    try {
      await api(`/api/projects/${p.id}`, "DELETE");
      setProjects((cur) => (cur ? cur.filter((x) => x.id !== p.id) : cur));
    } catch (err) {
      fail(err);
    }
  }

  async function addMember(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const form = e.currentTarget;
    try {
      await api(`/api/workspaces/${wsId}/members`, "POST", Object.fromEntries(new FormData(form)));
      form.reset();
      setMembers(await api<Member[]>(`/api/workspaces/${wsId}/members`));
    } catch (err) {
      fail(err);
    }
  }

  async function logout() {
    await api("/api/auth/logout", "POST");
    router.push("/login");
    router.refresh();
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl">Hello, {user.name.split(" ")[0]}</h1>
          <p className="mt-1 text-zinc-500">Pick a project to work with your team, or start a new one.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={wsId} onChange={(e) => setWsId(e.target.value)} className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Workspace">
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
          <button onClick={newWorkspace} className={ghost}><Icon name="plus" /> Workspace</button>
          <button onClick={logout} className={ghost} title="Sign out"><Icon name="logout" /> Sign out</button>
        </div>
      </div>

      {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

      <div className="mt-8 mb-3 flex items-center justify-between">
        <h2 className="text-lg">Your projects</h2>
        {canEdit && !!projects?.length && (
          <button onClick={() => setCreating((c) => !c)} className={creating ? ghost : btn}>
            {creating ? "Close" : <><Icon name="plus" /> New project</>}
          </button>
        )}
      </div>

      {showForm && (
        <section className="mb-6 rounded-lg border border-line">
          <h3 className="text-base">{projects?.length ? "New project" : "Create your first AI team"}</h3>
          <p className="mb-4 text-sm text-zinc-500">1. Choose a ready-made team &nbsp; 2. Name the project &nbsp; 3. Create</p>
          <form onSubmit={newProject} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Team template">
              {templates.map((t) => {
                const on = t.id === template;
                return (
                  <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => setTemplate(t.id)} title={t.description} className={`rounded-xl border p-3.5 text-left ${on ? "border-accent bg-accent-soft" : "border-line hover:border-zinc-400"}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-2xl" aria-hidden>{EMOJI[t.id] ?? "✨"}</span>
                      {on && <Icon name="check" className="h-4 w-4 text-accent" />}
                    </div>
                    <div className="mt-2 text-sm font-semibold">{t.name}</div>
                    <div className="mt-1 line-clamp-3 text-xs text-zinc-500">{t.description}</div>
                  </button>
                );
              })}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input name="name" placeholder="Project name (e.g. My online shop)" required className={input} />
              <input name="description" placeholder="What is it about? (optional)" className={input} />
            </div>
            <label className="flex items-start gap-2 text-sm text-zinc-600 dark:text-zinc-400">
              <input name="smartMix" type="checkbox" className="mt-1" />
              <span>Save money: use cheaper AI for research, SEO and writing roles (needs a Gemini, DeepSeek or OpenAI key).</span>
            </label>
            <button disabled={busy || !wsId} className={btn}>{busy ? "Creating…" : <>Create project <Icon name="arrow" /></>}</button>
          </form>
        </section>
      )}

      {projects === null ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />)}
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <li key={p.id} className="group relative">
              <Link href={`/projects/${p.id}`} className="block h-full rounded-xl border border-line bg-surface p-4 shadow-sm hover:border-accent hover:shadow-md">
                <div className="flex items-center gap-3 pr-8">
                  <Avatar name={p.name} size={40} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{p.name}</div>
                    <div className="text-xs text-zinc-500">{p._count.agents} people · {p._count.runs} tasks run</div>
                  </div>
                </div>
                <p className="mt-3 line-clamp-2 text-sm text-zinc-500">{p.description || "No description yet."}</p>
                <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent">Open <Icon name="arrow" className="h-3.5 w-3.5" /></span>
              </Link>
              {canManage && (
                <button type="button" onClick={() => deleteProject(p)} aria-label={`Delete ${p.name}`} title="Delete project" className="absolute right-3 top-3 rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950">
                  <Icon name="trash" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {wsId && !!projects?.length && <div className="mt-10"><Overview workspaceId={wsId} canManage={!!canManage} /></div>}

      <details className="mt-8 rounded-xl border border-line bg-surface p-4">
        <summary className="cursor-pointer text-sm font-semibold">People in this workspace ({members.length})</summary>
        <ul className="mt-3 space-y-2 text-sm">
          {members.map((m) => (
            <li key={m.id} className="flex items-center gap-3">
              <Avatar name={m.name} size={28} />
              <span className="min-w-0 flex-1 truncate">{m.name} <span className="text-zinc-500">{m.email}</span></span>
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">{m.role.toLowerCase()}</span>
            </li>
          ))}
        </ul>
        {canManage && (
          <form onSubmit={addMember} className="mt-4 flex flex-wrap gap-2">
            <input name="email" type="email" placeholder="Email of a registered user" required className={input + " max-w-xs"} />
            <select name="role" className="rounded-lg border border-line px-3 py-2 text-sm" defaultValue="MEMBER">
              <option value="ADMIN">Admin</option>
              <option value="MEMBER">Member</option>
              <option value="VIEWER">Viewer (view only)</option>
            </select>
            <button className={btn}>Invite</button>
          </form>
        )}
      </details>
    </main>
  );
}
