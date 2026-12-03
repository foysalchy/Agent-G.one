import { handle, requireUser } from "@/lib/auth";
import { BUILTIN_TEAMS, ROLE_CARDS } from "@/lib/library";
import { TEAM_TEMPLATES } from "@/lib/templates";

export const GET = handle(async () => {
  await requireUser();
  return Response.json({
    roles: ROLE_CARDS,
    teams: BUILTIN_TEAMS.map((t) => ({ id: t.id, name: t.name, description: t.description, size: t.agents.length, members: t.agents.map((a) => ({ key: a.key, name: a.name, role: a.role })) })),
    templates: TEAM_TEMPLATES.map((t) => ({ id: t.id, name: t.name, description: t.description })),
  });
});
