import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { buttonVariants } from "@/components/ui/button";
import { listCompanies, listOrgMembers, getSignedInUserId } from "@/features/companies/api";
import { CompaniesFilters } from "@/features/companies/companies-filters";
import { CompaniesTable } from "@/features/companies/companies-table";
import { ownerName } from "@/features/companies/company-row";
import {
  clearFilters,
  hasActiveFilters,
  listHref,
  parseListParams,
  withChange,
} from "@/features/companies/list-params";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Companies · Atlas CRM" };

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = parseListParams(await searchParams);
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let page: Awaited<ReturnType<typeof listCompanies>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [page, members, membership] = await Promise.all([
      listCompanies(current.id, params, userId),
      listOrgMembers(current.id),
      getCurrentMembership(),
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
        message="We could not load the companies. Please try again."
        retryHref={listHref(params)}
      />
    );
  }

  const canWrite = membership !== null && can(membership.capabilities, "companies.write");
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const rows = page.items.map((company) => ({
    ...company,
    ownerName: ownerName(company.ownerId, names),
  }));
  const filtered = hasActiveFilters(params);
  const firstPageHref = listHref(withChange(params, { cursor: undefined }));
  const nextHref =
    page.nextCursor === null ? null : listHref(withChange(params, { cursor: page.nextCursor }));
  const trulyEmpty = rows.length === 0 && params.cursor === undefined && !filtered;
  const createLink = (
    <Link href="/app/companies/new" className={buttonVariants({ size: "lg" })}>
      Create company
    </Link>
  );

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Companies</h1>
        {canWrite && !trulyEmpty ? createLink : null}
      </div>

      <CompaniesFilters params={params} members={members} currentUserId={userId} />
      {members.length >= 100 ? (
        <p className="text-sm text-muted-foreground">
          The owner filter lists the first 100 members of this organization.
        </p>
      ) : null}

      {rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6">
          {params.cursor !== undefined ? (
            <>
              <h2 className="text-lg font-semibold">No more companies</h2>
              <Link
                href={firstPageHref}
                className="text-sm font-medium underline underline-offset-4"
              >
                Back to first page
              </Link>
            </>
          ) : filtered ? (
            <>
              <h2 className="text-lg font-semibold">No companies match these filters</h2>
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
              <h2 className="text-lg font-semibold">No companies yet</h2>
              <p className="text-sm text-muted-foreground">
                {canWrite
                  ? "Companies are the organizations you sell to. Add your first one."
                  : "Companies appear here once someone with access adds them."}
              </p>
              {canWrite ? createLink : null}
            </>
          )}
        </div>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            Showing {rows.length} {rows.length === 1 ? "company" : "companies"}
            {nextHref === null ? "" : "; more are available"}.
          </p>
          <CompaniesTable rows={rows} params={params} />
          <nav aria-label="Companies pagination" className="flex flex-wrap items-center gap-4">
            {params.cursor !== undefined ? (
              <Link
                href={firstPageHref}
                className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
              >
                Back to first page
              </Link>
            ) : null}
            {nextHref !== null ? (
              <Link
                href={nextHref}
                className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
              >
                Next page
              </Link>
            ) : null}
            <span className="text-sm text-muted-foreground">
              Companies load 25 at a time; there is no page count.
            </span>
          </nav>
        </>
      )}
    </main>
  );
}
