import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { FsError, readText, writeText } from "@/lib/projectfs";

const fail = (e: unknown) => {
  if (e instanceof FsError) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
  throw e;
};

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/fs/file">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  try {
    return Response.json(await readText(id, new URL(req.url).searchParams.get("path") ?? ""));
  } catch (e) {
    return fail(e);
  }
});

// Save from the editor. Members can edit; viewers cannot.
export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/fs/file">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const parsed = z
    .object({ path: z.string().min(1).max(300), content: z.string(), baseMtime: z.number().optional(), force: z.boolean().optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "path and content required" }, { status: 400 });
  try {
    return Response.json(await writeText(id, parsed.data.path, parsed.data.content, parsed.data.baseMtime, parsed.data.force));
  } catch (e) {
    return fail(e);
  }
});
