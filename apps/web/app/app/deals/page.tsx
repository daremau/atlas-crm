import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ListPagination } from "@/components/list-parts";
import { buttonVariants } from "@/components/ui/button";
import { getCompany } from "@/features/companies/api";
import type { CompanyOption } from "@/features/companies/search";
import { getContact } from "@/features/contacts/api";
import type { ContactOption } from "@/features/contacts/search";
import { listDeals } from "@/features/deals/api";
import { DealsFilters } from "@/features/deals/deals-filters";
import { DealsTable } from "@/features/deals/deals-table";
import {
  clearFilters,
  hasActiveFilters,
  listHref,
  parseListParams,
  withChange,
} from "@/features/deals/list-params";
import { canCreateDeal } from "@/features/deals/permissions";
import { defaultFirst } from "@/features/deals/stages";
import { ViewSwitch } from "@/features/deals/view-switch";
import { boardHref, fromListParams } from "@/features/deals/board-params";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { listPipelines } from "@/features/pipelines/api";
import { ownerName } from "@/features/shared/owner-name";
import { droppedUrlKeys } from "@/features/shared/list-params";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Deals · Atlas CRM" };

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

/** The contact a `contactId` filter names, for the picker's label; never fails the page. */
async function contactForFilter(orgId: string, contactId: string): Promise<ContactOption> {
  try {
    const contact = await getContact(orgId, contactId);
    return {
      id: contact.id,
      fullName: contact.fullName,
      email: contact.email,
      companyName: contact.company?.name ?? null,
    };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return { id: contactId, fullName: "Unknown contact", email: null, companyName: null };
  }
}

export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params = parseListParams(raw);
  // Ids and bounds the parser dropped are removed from the URL instead of filtering silently:
  // the address bar never claims a filter that is not applied (CRM-019 N-2).
  if (
    droppedUrlKeys(raw, params, [
      "owner",
      "companyId",
      "contactId",
      "pipelineId",
      "stageId",
      "minValue",
      "maxValue",
      "closeFrom",
      "closeTo",
    ]).length > 0
  ) {
    redirect(listHref(params));
  }
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let page: Awaited<ReturnType<typeof listDeals>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  let pipelines: Awaited<ReturnType<typeof listPipelines>>;
  let companyFilter: CompanyOption | null;
  let contactFilter: ContactOption | null;
  try {
    [page, members, membership, pipelines, companyFilter, contactFilter] = await Promise.all([
      listDeals(current.id, params, userId),
      listOrgMembers(current.id),
      getCurrentMembership(),
      listPipelines(current.id),
      params.companyId === undefined
        ? Promise.resolve(null)
        : companyForFilter(current.id, params.companyId),
      params.contactId === undefined
        ? Promise.resolve(null)
        : contactForFilter(current.id, params.contactId),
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
        message="We could not load the deals. Please try again."
        retryHref={listHref(params)}
      />
    );
  }

  const canWrite = membership !== null && canCreateDeal(membership.capabilities);
  // A stage from another pipeline (CRM-022 F6) would filter to zero rows while the select says
  // "Any stage": drop it from the URL instead. An unknown pipeline drops with it. A stage alone
  // (no pipeline) is kept: the API filters on the stage itself.
  const pipeline = pipelines.find((item) => item.id === params.pipelineId) ?? null;
  if (params.pipelineId !== undefined && pipeline === null) {
    redirect(listHref(withChange(params, { pipelineId: undefined, stageId: undefined })));
  }
  const stageKnown =
    params.stageId !== undefined &&
    params.pipelineId !== undefined &&
    (pipeline?.stages.some((stage) => stage.id === params.stageId) ?? false);
  if (params.stageId !== undefined && params.pipelineId !== undefined && !stageKnown) {
    redirect(listHref(withChange(params, { stageId: undefined })));
  }
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const rows = page.items.map((deal) => ({ ...deal, ownerName: ownerName(deal.ownerId, names) }));
  const filtered = hasActiveFilters(params);
  const firstPageHref = listHref(withChange(params, { cursor: undefined }));
  const nextHref =
    page.nextCursor === null ? null : listHref(withChange(params, { cursor: page.nextCursor }));
  const trulyEmpty = rows.length === 0 && params.cursor === undefined && !filtered;
  const preselect = new URLSearchParams();
  if (params.companyId !== undefined) preselect.set("companyId", params.companyId);
  if (params.contactId !== undefined) preselect.set("contactId", params.contactId);
  if (params.pipelineId !== undefined) preselect.set("pipelineId", params.pipelineId);
  const createHref =
    preselect.size === 0 ? "/app/deals/new" : `/app/deals/new?${preselect.toString()}`;
  const createLink = (
    <Link href={createHref} className={buttonVariants({ size: "lg" })}>
      Create deal
    </Link>
  );

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Deals</h1>
        <div className="flex flex-wrap items-center gap-3">
          <ViewSwitch
            active="list"
            listHref={listHref(params)}
            boardHref={boardHref(fromListParams(params))}
          />
          {canWrite && !trulyEmpty ? createLink : null}
        </div>
      </div>

      <DealsFilters
        orgId={current.id}
        params={params}
        members={members}
        currentUserId={userId}
        pipelines={defaultFirst(pipelines)}
        companyFilter={companyFilter}
        contactFilter={contactFilter}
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
              <h2 className="text-lg font-semibold">No more deals</h2>
              <Link
                href={firstPageHref}
                className="text-sm font-medium underline underline-offset-4"
              >
                Back to first page
              </Link>
            </>
          ) : filtered ? (
            <>
              <h2 className="text-lg font-semibold">No deals match these filters</h2>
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
              <h2 className="text-lg font-semibold">No deals yet</h2>
              <p className="text-sm text-muted-foreground">
                {canWrite
                  ? "Deals are the sales you are working on. Add your first one."
                  : "Deals appear here once someone with access adds them."}
              </p>
              {canWrite ? createLink : null}
            </>
          )}
        </div>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            Showing {rows.length} {rows.length === 1 ? "deal" : "deals"}
            {nextHref === null ? "" : "; more are available"}.
          </p>
          <DealsTable rows={rows} params={params} />
          <ListPagination
            label="Deals pagination"
            hint="Deals load 25 at a time; there is no page count."
            firstHref={firstPageHref}
            nextHref={nextHref}
            onLaterPage={params.cursor !== undefined}
          />
        </>
      )}
    </main>
  );
}
