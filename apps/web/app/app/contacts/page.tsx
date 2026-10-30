import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { ListPagination } from "@/components/list-parts";
import { buttonVariants } from "@/components/ui/button";
import { getCompany } from "@/features/companies/api";
import type { CompanyOption } from "@/features/companies/search";
import { ownerName } from "@/features/shared/owner-name";
import { droppedUrlKeys } from "@/features/shared/list-params";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { listContacts } from "@/features/contacts/api";
import { ContactsFilters } from "@/features/contacts/contacts-filters";
import { ContactsTable } from "@/features/contacts/contacts-table";
import {
  clearFilters,
  hasActiveFilters,
  listHref,
  parseListParams,
} from "@/features/contacts/list-params";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { withChange } from "@/features/shared/list-params";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Contacts · Atlas CRM" };

/** The company a `companyId` filter names, for the picker's label; never fails the page. */
async function companyForFilter(orgId: string, companyId: string): Promise<CompanyOption> {
  try {
    const company = await getCompany(orgId, companyId);
    return { id: company.id, name: company.name, archived: company.archivedAt !== null };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return { id: companyId, name: "Unknown company", archived: false };
  }
}

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params = parseListParams(raw);
  // An id the parser dropped (CRM-019 N-2) is removed from the URL instead of filtering
  // silently: the address bar never claims a filter that is not applied.
  if (droppedUrlKeys(raw, params, ["owner", "companyId"]).length > 0) {
    redirect(listHref(params));
  }
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let page: Awaited<ReturnType<typeof listContacts>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  let companyFilter: CompanyOption | null;
  try {
    [page, members, membership, companyFilter] = await Promise.all([
      listContacts(current.id, params, userId),
      listOrgMembers(current.id),
      getCurrentMembership(),
      params.companyId === undefined
        ? Promise.resolve(null)
        : companyForFilter(current.id, params.companyId),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    // A cursor from another sort or filter (or an edited URL) is rejected: start over.
    if (error.status === 400 && params.cursor !== undefined) {
      redirect(listHref(withChange(params, { cursor: undefined })));
    }
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load the contacts. Please try again."
        retryHref={listHref(params)}
      />
    );
  }

  const canWrite = membership !== null && can(membership.capabilities, "contacts.write");
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const rows = page.items.map((contact) => ({
    ...contact,
    ownerName: ownerName(contact.ownerId, names),
  }));
  const filtered = hasActiveFilters(params);
  const firstPageHref = listHref(withChange(params, { cursor: undefined }));
  const nextHref =
    page.nextCursor === null ? null : listHref(withChange(params, { cursor: page.nextCursor }));
  const trulyEmpty = rows.length === 0 && params.cursor === undefined && !filtered;
  const createHref =
    params.companyId === undefined
      ? "/app/contacts/new"
      : `/app/contacts/new?companyId=${encodeURIComponent(params.companyId)}`;
  const createLink = (
    <Link href={createHref} className={buttonVariants({ size: "lg" })}>
      Create contact
    </Link>
  );

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Contacts</h1>
        {canWrite && !trulyEmpty ? createLink : null}
      </div>

      <ContactsFilters
        orgId={current.id}
        params={params}
        members={members}
        currentUserId={userId}
        companyFilter={companyFilter}
      />
      {members.length >= 100 ? (
        <p className="text-sm text-muted-foreground">
          The owner filter lists the first 100 members of this organization.
        </p>
      ) : null}

      {rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6">
          {params.cursor !== undefined ? (
            <>
              <h2 className="text-lg font-semibold">No more contacts</h2>
              <Link
                href={firstPageHref}
                className="text-sm font-medium underline underline-offset-4"
              >
                Back to first page
              </Link>
            </>
          ) : filtered ? (
            <>
              <h2 className="text-lg font-semibold">No contacts match these filters</h2>
              <p className="text-sm text-muted-foreground">
                Try a different search, or remove a filter.
              </p>
              <Link
                href={listHref(clearFilters(params))}
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Clear filters
              </Link>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold">No contacts yet</h2>
              <p className="text-sm text-muted-foreground">
                {canWrite
                  ? "Contacts are the people you sell to. Add your first one."
                  : "Contacts appear here once someone with access adds them."}
              </p>
              {canWrite ? createLink : null}
            </>
          )}
        </div>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            Showing {rows.length} {rows.length === 1 ? "contact" : "contacts"}
            {nextHref === null ? "" : "; more are available"}.
          </p>
          <ContactsTable rows={rows} params={params} />
          <ListPagination
            label="Contacts pagination"
            hint="Contacts load 25 at a time; there is no page count."
            firstHref={firstPageHref}
            nextHref={nextHref}
            onLaterPage={params.cursor !== undefined}
          />
        </>
      )}
    </main>
  );
}
