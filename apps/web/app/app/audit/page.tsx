import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { ListPagination } from "@/components/list-parts";
import { listAuditEvents } from "@/features/audit/api";
import { AuditFilters } from "@/features/audit/audit-filters";
import { AuditTable } from "@/features/audit/audit-table";
import type { AuditRow } from "@/features/audit/audit-table";
import { listHref, parseListParams, withChange } from "@/features/audit/list-params";
import { droppedUrlKeys } from "@/features/shared/list-params";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Audit log · Atlas CRM" };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params = parseListParams(raw);
  // Filter keys the parser dropped are removed from the URL instead of filtering silently.
  if (droppedUrlKeys(raw, params, ["entityType", "action", "actor", "from", "to"]).length > 0) {
    redirect(listHref(params));
  }
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  const membership = await getCurrentMembership().catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    throw error;
  });
  // Only audit.read holders see the page at all; the API is never called without it.
  if (membership === null || !can(membership.capabilities, "audit.read")) {
    return (
      <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <div className="rounded-xl border border-border p-6">
          <h2 className="text-lg font-semibold">You don&apos;t have access to the audit log</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Only owners, admins and managers can read the audit history.
          </p>
        </div>
      </main>
    );
  }

  let page: Awaited<ReturnType<typeof listAuditEvents>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  try {
    [page, members] = await Promise.all([
      listAuditEvents(current.id, params, userId),
      listOrgMembers(current.id),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    // A cursor from another filter set (or an edited URL) is rejected: start over.
    if (error.status === 400 && params.cursor !== undefined) {
      redirect(listHref(withChange(params, { cursor: undefined })));
    }
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load the audit log. Please try again."
        retryHref={listHref(params)}
      />
    );
  }

  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const rows: AuditRow[] = page.items.map((event) => ({
    event,
    actorName: event.actorId === null ? "System" : (names.get(event.actorId) ?? "Former member"),
  }));
  const filtered =
    params.entityType !== undefined ||
    params.action !== undefined ||
    params.actor !== undefined ||
    params.from !== undefined ||
    params.to !== undefined;
  const firstPageHref = listHref(withChange(params, { cursor: undefined }));
  const nextHref =
    page.nextCursor === null ? null : listHref(withChange(params, { cursor: page.nextCursor }));

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
      <AuditFilters params={params} members={members} currentUserId={userId} />
      {rows.length === 0 ? (
        <div className="rounded-xl border border-border p-6">
          <h2 className="text-lg font-semibold">
            {filtered ? "No events match these filters" : "No audit events yet"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {filtered
              ? "Try a different filter, or clear them."
              : "Changes to records, members and invitations will appear here."}
          </p>
        </div>
      ) : (
        <AuditTable rows={rows} />
      )}
      <ListPagination
        label="Audit pagination"
        hint="Events load 25 at a time; there is no page count."
        firstHref={firstPageHref}
        nextHref={nextHref}
        onLaterPage={params.cursor !== undefined}
      />
    </main>
  );
}
