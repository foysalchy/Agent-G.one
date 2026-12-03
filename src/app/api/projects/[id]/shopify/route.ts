import { handle, requireProject } from "@/lib/auth";
import { listProducts, shopInfo, shopifyConfig } from "@/lib/shopify";

// "Test": proves the saved store credentials work.
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/shopify">) => {
  const { id } = await ctx.params;
  await requireProject(id, "ADMIN");
  try {
    const c = await shopifyConfig(id);
    const [shop, products] = await Promise.all([shopInfo(c), listProducts(c, "", 5)]);
    return Response.json({ ok: true, message: `Connected to ${shop.name} (${shop.currency}). ${products.length ? `Latest products: ${products.map((p) => p.title).join(", ")}` : "No products yet."}` });
  } catch (e) {
    return Response.json({ ok: false, message: e instanceof Error ? e.message : "Connection failed" });
  }
});
