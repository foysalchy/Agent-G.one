import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { FsError, makeDir, moveEntry, removeEntry, writeText } from "@/lib/projectfs";

// New file, new folder, rename/move, delete.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/fs/op">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const parsed = z
    .object({ op: z.enum(["newfile", "mkdir", "rename", "delete"]), path: z.string().min(1).max(300), to: z.string().max(300).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const { op, path, to } = parsed.data;
  try {
    if (op === "newfile") {
      await writeText(id, path, "");
      return Response.json({ path });
    }
    if (op === "mkdir") {
      await makeDir(id, path);
      return Response.json({ path });
    }
    if (op === "rename") {
      if (!to) return Response.json({ error: "New name required" }, { status: 400 });
      return Response.json({ path: await moveEntry(id, path, to) });
    }
    await removeEntry(id, path);
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof FsError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
});
