import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { readiness, startPack, stopPack } from "@/lib/autopilot";
import { getSecrets, saveSecrets } from "@/lib/secrets";
import { targetText } from "@/lib/targets";
import { targetsSchema } from "@/lib/targetSchema";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/autopilot">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  return Response.json(await readiness(id));
});

// Unattended work spends money, so only the Chairman (owner/admin) can switch autopilot on or off.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/autopilot">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = z
    .object({
      action: z.enum(["start", "stop"]),
      pack: z.string(),
      niche: z.string().trim().max(300).default(""),
      location: z.string().trim().max(200).default(""),
      offer: z.string().trim().max(600).default(""),
      targets: targetsSchema.optional(), // sales packs: countries and cities
      perDay: z.number().int().min(1).max(10).optional(), // affiliate pack: product pages a day
      saver: z.boolean().default(true),
      tokenCap: z.number().int().min(0).max(500_000_000).default(0),
      autoSend: z.boolean().default(false),
      startAt: z.iso.datetime().optional(), // the one daily start time
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const d = parsed.data;
  try {
    if (d.action === "stop") return Response.json({ stopped: await stopPack(id, d.pack) });
    const sales = d.pack === "full-company" || d.pack === "client-hunting";
    if (sales) {
      if (!d.targets?.length) return Response.json({ error: "Choose at least one country to find clients in" }, { status: 400 });
      d.location = targetText(d.targets);
    }
    const affiliate = d.pack === "amazon-affiliate";
    if (affiliate) {
      const missing = (await readiness(id)).packs.find((p) => p.id === d.pack)!.needs.filter((n) => !n.ok);
      if (missing.length) return Response.json({ error: `Connect these first: ${missing.map((n) => n.label).join("; ")}` }, { status: 400 });
    }
    if (!d.niche || !d.location || !d.offer) return Response.json({ error: "Fill in all three boxes so the team knows what to look for" }, { status: 400 });
    if (sales) await saveSecrets(id, { ...(await getSecrets(id)), targets: d.targets });
    if (affiliate) await saveSecrets(id, { ...(await getSecrets(id)), affiliatePerDay: d.perDay ?? 3 });
    return Response.json(await startPack(id, d.pack, { niche: d.niche, location: d.location, offer: d.offer, perDay: d.perDay }, { saver: d.saver, tokenCap: d.tokenCap, autoSend: d.autoSend, startAt: d.startAt }));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
});
