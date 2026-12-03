import { SignJWT } from "jose";
import { handle, requireProject } from "@/lib/auth";
import { previewKey } from "@/lib/preview";
import { withBase } from "@/lib/basePath";

// Hands out a short-lived link so the website can be previewed with its CSS/JS/images (relative links keep working).
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/projects/[id]/fs/preview">) => {
  const { id } = await ctx.params;
  await requireProject(id);
  const token = await new SignJWT({ p: id }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("2h").sign(previewKey());
  return Response.json({ base: withBase(`/api/preview/${token}/`) });
});
