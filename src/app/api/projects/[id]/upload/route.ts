import { handle, requireProject } from "@/lib/auth";
import { saveAsset } from "@/lib/assets";

// Upload one or more files (brand logo, brief, screenshots…) into the project's assets/ folder.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/upload">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Send multipart form data" }, { status: 400 });
  const f = String(form.get("folder") ?? "assets");
  const folder = ({ screenshots: "assets/screenshots", references: "references", products: "products" } as Record<string, string>)[f] ?? "assets";
  const files = form.getAll("file").filter((f): f is File => f instanceof File).slice(0, 10);
  if (!files.length) return Response.json({ error: "No file received" }, { status: 400 });
  const saved = [];
  const failed: string[] = [];
  for (const file of files) {
    try {
      saved.push(await saveAsset(id, file.name, Buffer.from(await file.arrayBuffer()), folder));
    } catch (e) {
      failed.push(`${file.name}: ${e instanceof Error ? e.message : "failed"}`);
    }
  }
  if (!saved.length) return Response.json({ error: failed.join("; ") }, { status: 400 });
  return Response.json({ saved, failed });
});
