import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getDeal } from "@/features/deals/api";
import { DealDetail } from "@/features/deals/deal-detail";
import { canChooseDealOwner, canEditDeal } from "@/features/deals/permissions";
import { ownerName } from "@/features/shared/owner-name";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Deal · Atlas CRM" };

export default async function DealPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { dealId } = await params;
  const { notice } = await searchParams;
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
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  return (
    <DealDetail
      orgId={current.id}
      deal={deal}
      ownerName={ownerName(deal.ownerId, names)}
      members={members}
      currentUserId={userId}
      canEdit={canEditDeal(capabilities, deal.ownerId, userId)}
      canChooseOwner={canChooseDealOwner(capabilities)}
      initialNotice={notice === "created" ? "Deal created" : ""}
    />
  );
}
