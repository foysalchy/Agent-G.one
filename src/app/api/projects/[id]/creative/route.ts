import { handle, requireProject } from "@/lib/auth";
import { readText, tree } from "@/lib/projectfs";

const IMG = /\.(png|jpe?g|gif|webp|svg)$/i;
const VID = /\.(mp4|webm|mov|m4v)$/i;

// Everything the Creative tab needs: saved references, product images, generated outputs and the brand guide.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/creative">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const all = (await tree(id)).filter((e) => e.type === "file");
  const kind = (p: string) => (IMG.test(p) ? "image" : VID.test(p) ? "video" : "file");
  const pick = (prefix: string, media = false) =>
    all
      .filter((e) => e.path.startsWith(prefix))
      .filter((e) => !media || kind(e.path) !== "file")
      .map((e) => ({ path: e.path, kind: kind(e.path), size: e.size, mtime: e.mtime }))
      .sort((a, b) => b.mtime - a.mtime);
  let guide: { exists: boolean; mtime?: number; text?: string } = { exists: false };
  try {
    const g = await readText(id, "brand/brand-guide.md");
    guide = { exists: true, mtime: g.mtime, text: g.content.slice(0, 6000) };
  } catch {
    /* not written yet */
  }
  return Response.json({
    references: pick("references/"),
    products: [...pick("products/", true), ...pick("assets/", true).filter((f) => f.kind === "image")],
    outputs: pick("outputs/", true),
    guide,
  });
});
