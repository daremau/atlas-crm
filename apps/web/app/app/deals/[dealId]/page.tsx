import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import type { PipelineStage } from "@atlas/contracts";
import { ActivityTimelineSection } from "@/features/activities/activity-timeline-section";
import { parseActivityCursor } from "@/features/activities/links";
import { Suspense } from "react";
import { can } from "@atlas/contracts";
import { Skeleton } from "@/components/ui/skeleton";
import { getDeal } from "@/features/deals/api";
import { DealDetail } from "@/features/deals/deal-detail";
import { canChooseDealOwner, canEditDeal } from "@/features/deals/permissions";
import { canCreateTask } from "@/features/tasks/permissions";
import { RelatedTasksSection } from "@/features/tasks/related-tasks-section";
import { listPipelines } from "@/features/pipelines/api";
import { ownerName } from "@/features/shared/owner-name";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

const FALLBACK_TITLE = "Deal · Atlas CRM";

/** The deal's name in the tab title (CRM-022 F6); any failure keeps the generic title. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ dealId: string }>;
}): Promise<Metadata> {
  try {
    const { dealId } = await params;
    if (!z.uuid().safeParse(dealId).success) return { title: FALLBACK_TITLE };
    const { current } = await getOrganizationContext();
    if (current === null) return { title: FALLBACK_TITLE };
    const deal = await getDeal(current.id, dealId);
    return { title: `${deal.name} · Atlas CRM` };
  } catch {
    return { title: FALLBACK_TITLE };
  }
}

export default async function DealPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { dealId } = await params;
  const { notice, activityCursor } = await searchParams;
  // Anything that is not a uuid cannot be a deal of ours.
  if (!z.uuid().safeParse(dealId).success) notFound();

  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let deal: Awaited<ReturnType<typeof getDeal>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [deal, members, membership] = await Promise.all([
      getDeal(current.id, dealId),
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
        message="We could not load this deal. Please try again."
        retryHref={`/app/deals/${dealId}`}
      />
    );
  }

  const capabilities = membership?.capabilities ?? [];
  const canEdit = canEditDeal(capabilities, deal.ownerId, userId);
  // The stages for the move menu. A failure only hides the menu; the page still works.
  let stages: PipelineStage[] = [];
  if (canEdit && deal.archivedAt === null) {
    try {
      const pipelines = await listPipelines(current.id);
      stages = [...(pipelines.find((item) => item.id === deal.pipelineId)?.stages ?? [])].sort(
        (a, b) => a.position - b.position,
      );
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
  }
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  return (
    <DealDetail
      orgId={current.id}
      deal={deal}
      ownerName={ownerName(deal.ownerId, names)}
      members={members}
      currentUserId={userId}
      canEdit={canEdit}
      canChooseOwner={canChooseDealOwner(capabilities)}
      initialNotice={notice === "created" ? "Deal created" : ""}
      stages={stages}
      tasksSection={
        membership !== null && can(capabilities, "tasks.read.all") ? (
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <RelatedTasksSection
              orgId={current.id}
              owner={{ kind: "deal", id: deal.id }}
              canWrite={canCreateTask(capabilities)}
              capabilities={capabilities}
            />
          </Suspense>
        ) : null
      }
      timelineSection={
        can(capabilities, "activities.read") ? (
          <Suspense fallback={<Skeleton className="h-48 w-full" />}>
            <ActivityTimelineSection
              orgId={current.id}
              source={{
                kind: "deal",
                id: deal.id,
                companyId: deal.company?.id ?? null,
                primaryContactId: deal.primaryContact?.id ?? null,
              }}
              basePath={`/app/deals/${deal.id}`}
              cursor={parseActivityCursor(activityCursor)}
              canWrite={can(capabilities, "activities.write")}
              alsoOn={[deal.company?.name, deal.primaryContact?.fullName].filter(
                (name): name is string => name !== undefined,
              )}
            />
          </Suspense>
        ) : null
      }
    />
  );
}
