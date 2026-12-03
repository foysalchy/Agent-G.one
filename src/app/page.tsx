import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { TEAM_TEMPLATES } from "@/lib/templates";
import Dashboard from "@/components/Dashboard";

async function Content() {
  const user = await getUser();
  if (!user) redirect("/login");
  const order = ["ai-company", "seo-ranking", "dev-squad", "leads-sales", "dropshipping", "creative-studio", "personal-assistant"];
  const templates = TEAM_TEMPLATES.filter((t) => t.id !== "solo-ceo")
    .sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99))
    .map(({ id, name, description }) => ({ id, name, description }));
  return <Dashboard user={user} templates={templates} />;
}

export default function Home() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading…</p>}>
      <Content />
    </Suspense>
  );
}
