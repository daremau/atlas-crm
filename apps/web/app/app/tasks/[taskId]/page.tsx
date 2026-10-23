import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ownerName } from "@/features/shared/owner-name";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { getTask } from "@/features/tasks/api";
import { canChooseAssignee, canEditTask } from "@/features/tasks/permissions";
import { TaskDetail } from "@/features/tasks/task-detail";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Task · Atlas CRM" };

export default async function TaskPage({
  params,
  searchParams,
}: {
  params: Promise<{ taskId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { taskId } = await params;
  const { notice } = await searchParams;
  // Anything that is not a uuid cannot be a task of ours.
  if (!z.uuid().safeParse(taskId).success) notFound();

  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let task: Awaited<ReturnType<typeof getTask>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [task, members, membership] = await Promise.all([
      getTask(current.id, taskId),
      listOrgMembers(current.id),
      getCurrentMembership(),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    if (error.status === 404) notFound();
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this task. Please try again."
        retryHref={`/app/tasks/${taskId}`}
      />
    );
  }

  const capabilities = membership?.capabilities ?? [];
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const assigneeName = ownerName(task.assignedTo, names);
  return (
    <TaskDetail
      orgId={current.id}
      task={task}
      assigneeName={assigneeName}
      members={members}
      currentUserId={userId}
      canEdit={canEditTask(capabilities, task.assignedTo, userId)}
      canChooseAssignee={canChooseAssignee(capabilities)}
      initialNotice={notice === "created" ? "Task created" : ""}
      now={new Date().toISOString()}
    />
  );
}
