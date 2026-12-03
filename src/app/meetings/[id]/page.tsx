import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { HttpError, requireProject } from "@/lib/auth";
import MeetingRoom from "@/components/MeetingRoom";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const meeting = await db.meeting.findUnique({ where: { id } });
  if (!meeting) notFound();
  let access;
  try {
    access = await requireProject(meeting.projectId);
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) redirect("/login");
    notFound();
  }
  return <MeetingRoom meetingId={id} canEdit={access.member.role !== "VIEWER"} />;
}

export default function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading…</p>}>
      <Content params={params} />
    </Suspense>
  );
}
