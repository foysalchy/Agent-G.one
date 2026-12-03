import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { askGuide } from "@/lib/guideBot";

const schema = z.object({ messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) })).min(1).max(12) });

// Ask the built-in guide (spends a little AI credit)
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/guide">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success || p.data.messages.at(-1)!.role !== "user") return Response.json({ error: "Write your question (up to 4000 letters)" }, { status: 400 });
  // a conversation sent to a model has to start with the user
  const from = p.data.messages.findIndex((m) => m.role === "user");
  try {
    return Response.json(await askGuide(id, p.data.messages.slice(from)));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "The guide could not answer" }, { status: 400 });
  }
});
