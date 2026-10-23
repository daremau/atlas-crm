import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { can } from "@atlas/contracts";
import { ActivityTimelineSection } from "@/features/activities/activity-timeline-section";
import { parseActivityCursor } from "@/features/activities/links";
import { getContact } from "@/features/contacts/api";
import { canCreateDeal } from "@/features/deals/permissions";
import { RelatedDealsSection } from "@/features/deals/related-deals-section";
import { canCreateTask } from "@/features/tasks/permissions";
import { RelatedTasksSection } from "@/features/tasks/related-tasks-section";
import { ContactDetail } from "@/features/contacts/contact-detail";
import { ownerName } from "@/features/shared/owner-name";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Contact · Atlas CRM" };

export default async function ContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ contactId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { contactId } = await params;
  const { notice, activityCursor } = await searchParams;
  // Anything that is not a uuid cannot be a contact of ours.
  if (!z.uuid().safeParse(contactId).success) notFound();

  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let contact: Awaited<ReturnType<typeof getContact>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [contact, members, membership] = await Promise.all([
      getContact(current.id, contactId),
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
        message="We could not load this contact. Please try again."
        retryHref={`/app/contacts/${contactId}`}
      />
    );
  }

  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  return (
    <ContactDetail
      orgId={current.id}
      contact={contact}
      ownerName={ownerName(contact.ownerId, names)}
      members={members}
      currentUserId={userId}
      canWrite={membership !== null && can(membership.capabilities, "contacts.write")}
      initialNotice={notice === "created" ? "Contact created" : ""}
      timelineSection={
        membership !== null && can(membership.capabilities, "activities.read") ? (
          <Suspense fallback={<Skeleton className="h-48 w-full" />}>
            <ActivityTimelineSection
              orgId={current.id}
              source={{
                kind: "contact",
                id: contact.id,
                companyId: contact.company?.id ?? null,
              }}
              basePath={`/app/contacts/${contact.id}`}
              cursor={parseActivityCursor(activityCursor)}
              canWrite={can(membership.capabilities, "activities.write")}
              alsoOn={contact.company === null ? [] : [contact.company.name]}
            />
          </Suspense>
        ) : null
      }
      dealsSection={
        membership !== null ? (
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <RelatedDealsSection
              orgId={current.id}
              owner={{ kind: "contact", id: contact.id }}
              canWrite={canCreateDeal(membership.capabilities)}
            />
          </Suspense>
        ) : null
      }
      tasksSection={
        membership !== null && can(membership.capabilities, "tasks.read.all") ? (
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <RelatedTasksSection
              orgId={current.id}
              owner={{ kind: "contact", id: contact.id }}
              canWrite={canCreateTask(membership.capabilities)}
              capabilities={membership.capabilities}
            />
          </Suspense>
        ) : null
      }
    />
  );
}
