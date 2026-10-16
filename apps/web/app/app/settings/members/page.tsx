import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { assignableRoles, can } from "@atlas/contracts";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { listMembers } from "@/features/members/api";
import { MembersList } from "@/features/members/members-list";
import { listInvitations } from "@/features/invitations/api";
import { InviteMemberForm } from "@/features/invitations/invite-member-form";
import { PendingInvitations } from "@/features/invitations/pending-invitations";
import { roleLabel } from "@/features/organizations/roles";
import { ApiError } from "@/lib/api/errors";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Members · Atlas CRM" };

const BASE_PATH = "/app/settings/members";

/** A link to this page that keeps the other list's cursor. */
function href(params: { cursor?: string | undefined; icursor?: string | undefined }): string {
  const query = new URLSearchParams();
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  if (params.icursor !== undefined) query.set("icursor", params.icursor);
  const qs = query.toString();
  return qs === "" ? BASE_PATH : `${BASE_PATH}?${qs}`;
}

function PageNav({
  label,
  first,
  next,
}: {
  label: string;
  first: string | null;
  next: string | null;
}) {
  if (first === null && next === null) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap gap-4 text-sm font-medium">
      {first !== null ? (
        <Link
          href={first}
          className="inline-flex min-h-10 items-center underline underline-offset-4"
        >
          First page
        </Link>
      ) : null}
      {next !== null ? (
        <Link
          href={next}
          className="inline-flex min-h-10 items-center underline underline-offset-4"
        >
          Next page
        </Link>
      ) : null}
    </nav>
  );
}

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { cursor: rawCursor, icursor: rawInvitationCursor } = await searchParams;
  const cursor = typeof rawCursor === "string" && rawCursor !== "" ? rawCursor : undefined;
  const invitationCursor =
    typeof rawInvitationCursor === "string" && rawInvitationCursor !== ""
      ? rawInvitationCursor
      : undefined;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const currentUserId = data?.claims.sub;
  if (currentUserId === undefined) redirect("/sign-in");

  let page: Awaited<ReturnType<typeof listMembers>>;
  let invitations: Awaited<ReturnType<typeof listInvitations>> | undefined;
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    membership = await getCurrentMembership();
    const canInvite = membership !== null && can(membership.capabilities, "members.manage");
    [page, invitations] = await Promise.all([
      listMembers(current.id, cursor),
      canInvite ? listInvitations(current.id, invitationCursor) : Promise.resolve(undefined),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel error={error} message="We could not load the members. Please try again." />
    );
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          People in {current.name}. You are {roleLabel(current.role).toLowerCase()}.
        </p>
      </div>
      <MembersList
        orgId={current.id}
        members={page.items}
        currentUserId={currentUserId}
        capabilities={membership?.capabilities ?? []}
      />
      <PageNav
        label="Members pagination"
        first={cursor !== undefined ? href({ icursor: invitationCursor }) : null}
        next={
          page.nextCursor !== null
            ? href({ cursor: page.nextCursor, icursor: invitationCursor })
            : null
        }
      />
      {invitations !== undefined ? (
        <>
          <InviteMemberForm
            orgId={current.id}
            roles={assignableRoles(membership?.capabilities ?? [])}
          />
          <PendingInvitations orgId={current.id} invitations={invitations.items} />
          <PageNav
            label="Invitations pagination"
            first={invitationCursor !== undefined ? href({ cursor }) : null}
            next={
              invitations.nextCursor !== null
                ? href({ cursor, icursor: invitations.nextCursor })
                : null
            }
          />
        </>
      ) : null}
    </main>
  );
}
