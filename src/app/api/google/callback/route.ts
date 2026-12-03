import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { finishConnect, readState } from "@/lib/google";

// Google sends the Chairman back here with a one-time code.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (projectId: string | null, msg: string) => Response.redirect(`${process.env.APP_URL || url.origin}${projectId ? `/projects/${projectId}` : "/"}?google=${encodeURIComponent(msg)}#integrations`, 302);
  let projectId: string | null = null;
  try {
    const { projectId: pid, userId } = await readState(url.searchParams.get("state") ?? "");
    projectId = pid;
    const user = await getUser();
    if (!user || user.id !== userId) return back(pid, "Please sign in again, then reconnect");
    const project = await db.project.findUnique({ where: { id: pid } });
    const member = project && (await db.member.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId: project.workspaceId } } }));
    if (!member || !["OWNER", "ADMIN"].includes(member.role)) return back(pid, "Only the Chairman can connect Google");
    const err = url.searchParams.get("error");
    if (err) return back(pid, `Google said: ${err}`);
    const code = url.searchParams.get("code");
    if (!code) return back(pid, "No code received from Google");
    await finishConnect(pid, code, `${process.env.APP_URL || url.origin}/api/google/callback`);
    return back(pid, "connected");
  } catch (e) {
    return back(projectId, e instanceof Error ? e.message : "Connection failed");
  }
}
