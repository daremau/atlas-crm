import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { listDeals } from "@/features/deals/api";
import { BoardFilters } from "@/features/deals/board/board-filters";
import { toBoardCard } from "@/features/deals/board/board-model";
import type { BoardCard } from "@/features/deals/board/board-model";
import { DealBoard } from "@/features/deals/board/deal-board";
import {
  COLUMN_LIMIT,
  boardHref,
  clearBoardFilters,
  hasBoardFilters,
  listHrefForBoard,
  parseBoardParams,
  toListParams,
} from "@/features/deals/board-params";
import { canCreateDeal, canEditDeal } from "@/features/deals/permissions";
import { defaultFirst } from "@/features/deals/stages";
import { ViewSwitch } from "@/features/deals/view-switch";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { listPipelines } from "@/features/pipelines/api";
import { ownerName } from "@/features/shared/owner-name";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Pipeline board · Atlas CRM" };

export default async function PipelineBoardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = parseBoardParams(await searchParams);
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let pipelines: Awaited<ReturnType<typeof listPipelines>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [pipelines, members, membership] = await Promise.all([
      listPipelines(current.id),
      listOrgMembers(current.id),
      getCurrentMembership(),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load the board. Please try again."
        retryHref={boardHref(params)}
      />
    );
  }

  const ordered = defaultFirst(pipelines);
  // An unknown (or other organization's) pipeline id falls back to the default pipeline.
  const pipeline = ordered.find((item) => item.id === params.pipelineId) ?? ordered[0];
  const switchProps = {
    listHref: listHrefForBoard(params),
    boardHref: boardHref(params),
  };
  // Creating from the board starts the deal in the pipeline being viewed (CRM-031).
  const newDealHref =
    pipeline === undefined ? "/app/deals/new" : `/app/deals/new?pipelineId=${pipeline.id}`;

  if (pipeline === undefined) {
    return (
      <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">Pipeline board</h1>
        <p className="text-sm text-muted-foreground">This organization has no pipeline yet.</p>
      </main>
    );
  }

  const stages = [...pipeline.stages].sort((a, b) => a.position - b.position);
  const shown = { ...params, pipelineId: pipeline.id };
  let pages: Awaited<ReturnType<typeof listDeals>>[];
  try {
    pages = await Promise.all(
      stages.map((stage) =>
        listDeals(
          current.id,
          {
            ...toListParams(shown, stage.id),
            sort: "updatedAt",
            dir: "desc",
            archived: "active",
          },
          userId,
          COLUMN_LIMIT,
        ),
      ),
    );
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load the board. Please try again."
        retryHref={boardHref(params)}
      />
    );
  }

  const capabilities = membership?.capabilities ?? [];
  const canCreate = canCreateDeal(capabilities);
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const cards: BoardCard[] = pages.flatMap((page) =>
    page.items.map((deal) =>
      toBoardCard(
        deal,
        ownerName(deal.ownerId, names),
        canEditDeal(capabilities, deal.ownerId, userId),
      ),
    ),
  );
  const truncatedStageIds = stages
    .filter(
      (_, index) => pages[index]?.nextCursor !== null && pages[index]?.nextCursor !== undefined,
    )
    .map((stage) => stage.id);
  const viewAllHrefs = Object.fromEntries(
    stages.map((stage) => [stage.id, listHrefForBoard(shown, stage.id)]),
  );
  const filtered = hasBoardFilters(params);

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          id="board-heading"
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight outline-none"
        >
          Deals
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <ViewSwitch active="board" {...switchProps} />
          {canCreate && cards.length > 0 ? (
            <Link href={newDealHref} className={buttonVariants({ size: "lg" })}>
              Create deal
            </Link>
          ) : null}
        </div>
      </div>

      <BoardFilters
        params={params}
        pipelineId={pipeline.id}
        pipelines={ordered}
        members={members}
        currentUserId={userId}
      />

      {cards.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6">
          {filtered ? (
            <>
              <h2 className="text-lg font-semibold">No deals match these filters</h2>
              <p className="text-sm text-muted-foreground">
                Try a different search, or remove a filter.
              </p>
              <Link
                href={boardHref(clearBoardFilters(params))}
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Clear filters
              </Link>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold">No deals in this pipeline yet</h2>
              <p className="text-sm text-muted-foreground">
                {canCreate
                  ? "Deals you add appear here, one column per stage."
                  : "Deals appear here once someone with access adds them."}
              </p>
              {canCreate ? (
                <Link href={newDealHref} className={buttonVariants({ size: "lg" })}>
                  Create deal
                </Link>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <DealBoard
          orgId={current.id}
          stages={stages}
          cards={cards}
          truncatedStageIds={truncatedStageIds}
          viewAllHrefs={viewAllHrefs}
        />
      )}
    </main>
  );
}
