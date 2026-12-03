/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs/promises";
import path from "node:path";
import { getSecrets } from "./secrets";

const API = "https://api.github.com";

async function gh(token: string, method: string, url: string, body?: unknown) {
  const res = await fetch(API + url, {
    method,
    signal: AbortSignal.timeout(30_000),
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "AigentG",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json: json as Record<string, any> | null };
}

/** Commits every project file in ONE commit via the Git Data API (no git binary needed). Creates the repo (private) if missing. */
export async function pushToGithub(projectId: string, workspaceRoot: string, files: string[], message: string) {
  const s = (await getSecrets(projectId)).github;
  if (!s?.token || !s.repo) throw new Error("GitHub is not configured for this project (repo + token)");
  const { repo, token } = s;
  const branch = s.branch || "main";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Repo must look like owner/name");

  let r = await gh(token, "GET", `/repos/${repo}`);
  if (r.status === 404) {
    const name = repo.split("/")[1];
    const c = await gh(token, "POST", "/user/repos", { name, private: true, auto_init: true });
    if (c.status >= 300) throw new Error(`Could not create repo: ${c.json?.message ?? c.status}`);
    r = await gh(token, "GET", `/repos/${repo}`);
  }
  if (r.status >= 300) throw new Error(`GitHub: ${r.json?.message ?? r.status}`);

  let ref = await gh(token, "GET", `/repos/${repo}/git/ref/heads/${branch}`);
  if (ref.status === 404 || ref.status === 409) {
    // empty repo or missing branch: seed with a first commit through the contents API
    const init = await gh(token, "PUT", `/repos/${repo}/contents/.gitkeep`, { message: "Initial commit", content: "", branch });
    if (init.status >= 300 && init.status !== 422) throw new Error(`GitHub init failed: ${init.json?.message ?? init.status}`);
    ref = await gh(token, "GET", `/repos/${repo}/git/ref/heads/${branch}`);
  }
  if (ref.status >= 300) throw new Error(`GitHub ref: ${ref.json?.message ?? ref.status}`);
  const parent: string = ref.json!.object.sha;
  const parentCommit = await gh(token, "GET", `/repos/${repo}/git/commits/${parent}`);
  const baseTree: string = parentCommit.json!.tree.sha;

  if (!files.length) throw new Error("The project has no files to push yet");
  const tree: { path: string; mode: string; type: string; sha: string }[] = [];
  for (const f of files) {
    const content = await fs.readFile(path.join(workspaceRoot, projectId, f));
    const b = await gh(token, "POST", `/repos/${repo}/git/blobs`, { content: content.toString("base64"), encoding: "base64" });
    if (b.status >= 300) throw new Error(`Blob upload failed for ${f}: ${b.json?.message ?? b.status}`);
    tree.push({ path: f, mode: "100644", type: "blob", sha: b.json!.sha });
  }
  const t = await gh(token, "POST", `/repos/${repo}/git/trees`, { base_tree: baseTree, tree });
  if (t.status >= 300) throw new Error(`Tree failed: ${t.json?.message ?? t.status}`);
  const c = await gh(token, "POST", `/repos/${repo}/git/commits`, { message, tree: t.json!.sha, parents: [parent] });
  if (c.status >= 300) throw new Error(`Commit failed: ${c.json?.message ?? c.status}`);
  const u = await gh(token, "PATCH", `/repos/${repo}/git/refs/heads/${branch}`, { sha: c.json!.sha });
  if (u.status >= 300) throw new Error(`Ref update failed: ${u.json?.message ?? u.status}`);
  return { url: `https://github.com/${repo}/commit/${c.json!.sha}`, files: files.length, repo, branch };
}
