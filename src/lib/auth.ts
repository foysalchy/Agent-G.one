import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import bcrypt from "bcryptjs";
import { db } from "./db";

const COOKIE = "aigentg_session";
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET ?? "");

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

async function overHttps() {
  const proto = (await headers()).get("x-forwarded-proto");
  return proto ? proto.split(",")[0].trim() === "https" : process.env.NODE_ENV === "production";
}

export async function createSession(userId: string) {
  const token = await new SignJWT({ uid: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("7d")
    .sign(secret());
  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // follows how the visitor actually reached us; a web server in front says so in this header
    secure: await overHttps(),
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete(COOKIE);
}

export async function getUser() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const user = await db.user.findUnique({
      where: { id: String(payload.uid) },
      select: { id: true, email: true, name: true },
    });
    return user;
  } catch {
    return null;
  }
}

export async function requireUser() {
  const user = await getUser();
  if (!user) throw new HttpError(401, "Not logged in");
  return user;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const RANK: Record<string, number> = { VIEWER: 0, MEMBER: 1, ADMIN: 2, OWNER: 3 };

/** Server-side tenant check: user must be a member of the workspace with at least `min` role. */
export async function requireMember(workspaceId: string, min: keyof typeof RANK = "VIEWER") {
  const user = await requireUser();
  const m = await db.member.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId } },
  });
  if (!m || RANK[m.role] < RANK[min]) throw new HttpError(403, "Forbidden");
  return { user, member: m };
}

export async function requireProject(projectId: string, min: keyof typeof RANK = "VIEWER") {
  const project = await db.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Project not found");
  const ctx = await requireMember(project.workspaceId, min);
  return { project, ...ctx };
}

/** Wrap a route handler so HttpError becomes a JSON response. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Server error" }, { status: 500 });
    }
  };
}
