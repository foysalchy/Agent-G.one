import { z } from "zod";
import { handle, requireProject } from "@/lib/auth";
import { getSecrets } from "@/lib/secrets";
import { account, campaignInsights, fbConfig, listCampaigns, setCampaignStatus, setDailyBudget } from "@/lib/fbads";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/ads">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  if (!(await getSecrets(id)).fbads?.token) return Response.json({ connected: false });
  try {
    const cfg = await fbConfig(id);
    const [acc, campaigns, insights] = await Promise.all([account(cfg), listCampaigns(cfg), campaignInsights(cfg)]);
    return Response.json({ connected: true, account: acc, maxDailyBudget: cfg.maxDailyBudget, campaigns, insights });
  } catch (e) {
    return Response.json({ connected: true, error: e instanceof Error ? e.message : "Facebook request failed" });
  }
});

// The Chairman controls campaigns directly (no agent involved): on/off and daily budget (capped).
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/ads">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  const parsed = z
    .object({ campaignId: z.string().regex(/^\d+$/), status: z.enum(["ACTIVE", "PAUSED"]).optional(), dailyBudget: z.number().positive().optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "campaignId and status or dailyBudget required" }, { status: 400 });
  try {
    const cfg = await fbConfig(id);
    if (parsed.data.status) await setCampaignStatus(cfg, parsed.data.campaignId, parsed.data.status);
    if (parsed.data.dailyBudget) await setDailyBudget(cfg, parsed.data.campaignId, parsed.data.dailyBudget);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 502 });
  }
});
