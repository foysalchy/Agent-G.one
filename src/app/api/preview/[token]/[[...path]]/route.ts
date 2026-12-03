import { jwtVerify } from "jose";
import { mimeOf } from "@/lib/assets";
import { previewKey } from "@/lib/preview";
import { readRaw } from "@/lib/projectfs";

// Serves the project's files for the live preview. The token in the URL (not a cookie) authorises it, and the response is
// sandboxed so the previewed site can never touch this app's cookies or API.
export async function GET(_req: Request, ctx: RouteContext<"/api/preview/[token]/[[...path]]">) {
  const { token, path } = await ctx.params;
  let projectId: string;
  try {
    projectId = String((await jwtVerify(token, previewKey())).payload.p);
  } catch {
    return new Response("Preview link expired. Open the preview again from the editor.", { status: 401 });
  }
  let rel = (path ?? []).map(decodeURIComponent).join("/");
  if (!rel || rel.endsWith("/")) rel += "index.html";
  try {
    const data = await readRaw(projectId, rel);
    const ext = rel.split(".").pop()?.toLowerCase();
    const type = ext === "html" || ext === "htm" ? "text/html; charset=utf-8" : mimeOf(rel);
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": type,
        "content-security-policy": "sandbox allow-scripts allow-forms allow-popups allow-modals",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
