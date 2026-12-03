import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { startRun } from "@/lib/engine";

const SIZES: Record<string, [number, number, string]> = {
  square: [1080, 1080, "Instagram/Facebook square post"],
  portrait: [1080, 1350, "Instagram portrait post"],
  story: [1080, 1920, "story / reel / TikTok vertical"],
  banner: [1200, 628, "link/ad banner"],
  landscape: [1280, 720, "YouTube / landscape 16:9"],
};

// Starts the creative studio on a brief: build the brand guide, or create images/videos in the brand style.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/creative/start">) => {
  const { id } = await ctx.params;
  await requireProject(id, "MEMBER");
  const parsed = z
    .object({
      mode: z.enum(["guide", "create"]),
      kind: z.enum(["image", "video", "both"]).default("image"),
      product: z.string().max(200).optional(),
      title: z.string().max(300).default(""),
      specs: z.string().max(3000).default(""),
      notes: z.string().max(2000).default(""),
      size: z.string().default("square"),
      seconds: z.number().min(3).max(30).default(10),
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid brief" }, { status: 400 });
  const d = parsed.data;

  if (d.mode === "guide") {
    const run = await startRun(
      id,
      "Build the brand guide from the saved references",
      "BRAND GUIDE TASK. The Brand Analyst must study EVERY file in references/ (list_files; view_image for pictures, view_video_frames with 4-6 frames for each video) and any logo in assets/, then write brand/brand-guide.md with write_file (overwrite an existing guide, keeping what is still true). The Creative Director reviews it and reports the path. Only the creative team works on this. If references/ is empty, say so and stop.",
    );
    return Response.json({ runId: run.id });
  }

  if (!d.title.trim() && !d.specs.trim() && !d.notes.trim() && !d.product) return Response.json({ error: "Tell the team what to create: a title, specs, a product image or notes" }, { status: 400 });
  const [w, h, label] = SIZES[d.size] ?? SIZES.square;
  const wants = d.kind === "both" ? "BOTH a finished image (PNG) AND a short video" : d.kind === "video" ? "a short video" : "a finished image (PNG)";
  const brief =
    `CREATIVE BRIEF FROM THE CHAIRMAN. Deliver ${wants} for this product, in the brand's style.\n` +
    `Canvas: ${w}x${h} (${label}).${d.kind !== "image" ? ` Video length: about ${d.seconds} seconds.` : ""}\n` +
    `Product title: ${d.title || "(not given: derive it from the product image)"}\n` +
    `Specs / key points to show: ${d.specs || "(none given)"}\n` +
    `Product image: ${d.product ? `${d.product} (look at it with view_image)` : "(none given: use any product image found in products/ or assets/, otherwise design with typography and shapes only)"}\n` +
    `${d.notes ? `Extra notes: ${d.notes}\n` : ""}` +
    "PROCESS: (1) The Creative Director checks whether brand/brand-guide.md exists. If NOT, the Brand Analyst builds it first from references/ (view_image, view_video_frames) and saves it. " +
    "(2) The Graphic Designer and/or Video Editor create the deliverable(s) following the guide EXACTLY (palette, typography, layout, tone), rendering with render_design / render_video, then verifying their own result (view_image / view_video_frames) and fixing problems until it looks professional. " +
    "(3) Final files are in outputs/. The Creative Director reviews them and reports the exact paths. Do not touch anything outside the creative work.";
  const run = await startRun(id, `Create ${d.kind === "both" ? "image + video" : d.kind}: ${d.title || "creative brief"}`.slice(0, 200), brief);
  return Response.json({ runId: run.id });
});
