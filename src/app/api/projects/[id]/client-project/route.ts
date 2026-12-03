import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { MAX_UPLOAD } from "@/lib/assets";
import { handOver } from "@/lib/clientProject";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/client-project">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Send the form" }, { status: 400 });
  const text = (k: string) => String(form.get(k) ?? "");
  const p = z
    .object({ client: z.string().trim().min(1).max(100), requirements: z.string().trim().min(1).max(12_000), price: z.string().max(200), deadline: z.string().max(200), leadId: z.string().max(100), taskId: z.string().max(100) })
    .safeParse({ client: text("client"), requirements: text("requirements"), price: text("price"), deadline: text("deadline"), leadId: text("leadId"), taskId: text("taskId") });
  if (!p.success) return Response.json({ error: "Write the client name and what to build" }, { status: 400 });
  const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 10);
  try {
    if (files.reduce((a, f) => a + f.size, 0) > MAX_UPLOAD) throw new Error("Files are larger than 10 MB together");
    const data = [];
    for (const f of files) data.push({ name: f.name, data: Buffer.from(await f.arrayBuffer()) });
    return Response.json(await handOver(id, p.data, data));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
});
