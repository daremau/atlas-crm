import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { can } from "@atlas/contracts";
import { getCompany } from "@/features/companies/api";
import { ActivityTimelineSection } from "@/features/activities/activity-timeline-section";
import { parseActivityCursor } from "@/features/activities/links";
import { CompanyDetail } from "@/features/companies/company-detail";
import { ownerName } from "@/features/shared/owner-name";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { canCreateDeal } from "@/features/deals/permissions";
import { canCreateTask } from "@/features/tasks/permissions";
import { RelatedTasksSection } from "@/features/tasks/related-tasks-section";
import { RelatedDealsSection } from "@/features/deals/related-deals-section";
import { CompanyContactsSection } from "@/features/contacts/company-contacts-section";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Company · Atlas CRM" };

export default async function CompanyPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { companyId } = await params;
  const { notice, activityCursor } = await searchParams;
  // Anything that is not a uuid cannot be a company of ours.
  if (!z.uuid().safeParse(companyId).success) notFound();

  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let company: Awaited<ReturnType<typeof getCompany>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [company, members, membership] = await Promise.all([
      getCompany(current.id, companyId),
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
        message="We could not load this company. Please try again."
        retryHref={`/app/companies/${companyId}`}
      />
    );
  }

  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const canWriteContacts = membership !== null && can(membership.capabilities, "contacts.write");
  const canReadContacts = membership !== null && can(membership.capabilities, "contacts.read");
  return (
    <CompanyDetail
      orgId={current.id}
      company={company}
      ownerName={ownerName(company.ownerId, names)}
      members={members}
      currentUserId={userId}
      canWrite={membership !== null && can(membership.capabilities, "companies.write")}
      initialNotice={notice === "created" ? "Company created" : ""}
      contactsSection={
        canReadContacts ? (
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <CompanyContactsSection
              orgId={current.id}
              companyId={company.id}
              canWrite={canWriteContacts}
            />
          </Suspense>
        ) : null
      }
      timelineSection={
        membership !== null && can(membership.capabilities, "activities.read") ? (
          <Suspense fallback={<Skeleton className="h-48 w-full" />}>
            <ActivityTimelineSection
              orgId={current.id}
              source={{ kind: "company", id: company.id }}
              basePath={`/app/companies/${company.id}`}
              cursor={parseActivityCursor(activityCursor)}
              canWrite={can(membership.capabilities, "activities.write")}
              alsoOn={[]}
            />
          </Suspense>
        ) : null
      }
      dealsSection={
        membership !== null ? (
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <RelatedDealsSection
              orgId={current.id}
              owner={{ kind: "company", id: company.id }}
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
              owner={{ kind: "company", id: company.id }}
              canWrite={canCreateTask(membership.capabilities)}
              capabilities={membership.capabilities}
            />
          </Suspense>
        ) : null
      }
    />
  );
}
