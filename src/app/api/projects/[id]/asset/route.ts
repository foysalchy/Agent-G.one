import { handle, requireProject } from "@/lib/auth";
import { deleteAsset, mimeOf, readAssetRaw } from "@/lib/assets";

const SAFE = {
  "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
  "x-content-type-options": "nosniff",
  "cache-control": "private, max-age=300",
};

// Serves a stored file (image previews, video playback with seeking, downloads). Locked down so uploaded SVG/HTML can never run scripts.
export const GET = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/asset">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const p = new URL(req.url).searchParams.get("path") ?? "";
  try {
    const data = await readAssetRaw(id, p);
    const type = mimeOf(p);
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
    if (range && data.length) {
      const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2] || 0));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
      if (start > end || start >= data.length) return new Response(null, { status: 416, headers: { "content-range": `bytes */${data.length}` } });
      return new Response(new Uint8Array(data.subarray(start, end + 1)), {
        status: 206,
        headers: { ...SAFE, "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${data.length}`, "content-length": String(end - start + 1) },
      });
    }
    return new Response(new Uint8Array(data), { headers: { ...SAFE, "content-type": type, "accept-ranges": "bytes", "content-length": String(data.length) } });
  } catch {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
});

export const DELETE = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/asset">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  try {
    await deleteAsset(id, new URL(req.url).searchParams.get("path") ?? "");
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
});
