import { handle, requireProject } from "@/lib/auth";
import { getSecrets } from "@/lib/secrets";
import { SERVICES, authUrl, signState, type GoogleService } from "@/lib/google";

// Starts the Google sign-in. The Chairman is sent to Google's consent screen for exactly the services they ticked.
export const GET = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/google/connect">) => {
  const { id } = await ctx.params;
  const { user } = await requireProject(id, "ADMIN");
  const g = (await getSecrets(id)).google;
  if (!g?.clientId || !g.clientSecret) return Response.json({ error: "Save your Google client id and secret first" }, { status: 400 });
  const services = g.services.filter((s): s is GoogleService => (SERVICES as string[]).includes(s));
  if (!services.length) return Response.json({ error: "Tick at least one Google service" }, { status: 400 });
  const redirectUri = `${process.env.APP_URL || new URL(req.url).origin}/api/google/callback`;
  return Response.redirect(authUrl(g.clientId, redirectUri, services, await signState(id, user.id)), 302);
});
