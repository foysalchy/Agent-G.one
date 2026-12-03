import { db } from "@/lib/db";
import { handle, requireProject } from "@/lib/auth";

// Server-Sent Events: polls new events for the run and pushes them until the run ends.
export const GET = handle(async (req: Request, ctx: RouteContext<"/api/runs/[id]/stream">) => {
  const { id } = await ctx.params;
  const run = await db.run.findUnique({ where: { id } });
  if (!run) return Response.json({ error: "Run not found" }, { status: 404 });
  await requireProject(run.projectId);

  const enc = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      req.signal.addEventListener("abort", () => {
        closed = true;
      });
      let cursor: string | null = null; // last seen event id
      let lastTime = new Date(0);
      const seen = new Set<string>();
      while (!closed) {
        const events = await db.event.findMany({
          where: { runId: id, createdAt: { gte: lastTime } },
          orderBy: { createdAt: "asc" },
        });
        for (const e of events) {
          if (seen.has(e.id)) continue;
          seen.add(e.id);
          cursor = e.id;
          lastTime = e.createdAt;
          send("event", e);
        }
        const fresh = await db.run.findUnique({ where: { id } });
        if (fresh) send("run", { status: fresh.status, tokensIn: fresh.tokensIn, tokensOut: fresh.tokensOut, result: fresh.result });
        if (!fresh || fresh.status !== "RUNNING") {
          // flush any events written right before completion
          await new Promise((r) => setTimeout(r, 400));
          const tail = await db.event.findMany({ where: { runId: id }, orderBy: { createdAt: "asc" } });
          for (const e of tail) if (!seen.has(e.id)) send("event", e);
          send("end", { cursor });
          break;
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
      controller.close();
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
});
