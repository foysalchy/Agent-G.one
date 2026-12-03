import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { HttpError, requireProject } from "@/lib/auth";
import ProjectView from "@/components/ProjectView";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let access;
  try {
    access = await requireProject(id);
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) redirect("/login");
    notFound();
  }
  const { project, member } = access;
  return <ProjectView project={{ id: project.id, name: project.name, description: project.description }} canEdit={member.role !== "VIEWER"} canManage={member.role === "OWNER" || member.role === "ADMIN"} />;
}

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading…</p>}>
      <Content params={params} />
    </Suspense>
  );
}
