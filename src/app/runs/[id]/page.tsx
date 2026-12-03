import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { HttpError, requireProject } from "@/lib/auth";
import RunView from "@/components/RunView";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = await db.run.findUnique({ where: { id } });
  if (!run) notFound();
  let access;
  try {
    access = await requireProject(run.projectId);
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) redirect("/login");
    notFound();
  }
  return <RunView runId={id} projectId={run.projectId} canEdit={access.member.role !== "VIEWER"} canManage={access.member.role === "OWNER" || access.member.role === "ADMIN"} />;
}

export default function RunPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading…</p>}>
      <Content params={params} />
    </Suspense>
  );
}
