import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { listOrgMembers } from "@/features/shared/session-data";
import { ApiError } from "@/lib/api/errors";
import { listActivities } from "./api";
import { ActivityTimeline } from "./activity-timeline";
import { LogActivityForm } from "./log-activity-form";
import { activityLinks, timelineTarget } from "./links";
import type { LinkSource } from "./links";

/**
 * The "Activity" section of a deal, contact or company page: the log form and the timeline, both
 * server-rendered behind Suspense. A failed fetch renders inline in this section only.
 *
 * `basePath` is the page's own path; the cursor lives in `?activityCursor=` so a page of older
 * activity is a plain link (URL-driven, D-047).
 */
export async function ActivityTimelineSection({
  orgId,
  source,
  basePath,
  cursor,
  canWrite,
  alsoOn,
}: {
  orgId: string;
  source: LinkSource;
  basePath: string;
  cursor: string | undefined;
  canWrite: boolean;
  /** Names of the other records a new entry is linked to (D-064). */
  alsoOn: readonly string[];
}) {
  const target = timelineTarget(source);
  let page: Awaited<ReturnType<typeof listActivities>> | null = null;
  let requestId: string | undefined;
  try {
    page = await listActivities(orgId, target, cursor);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    // A cursor the API refuses (edited by hand, or from another list): back to the latest.
    if (error.status === 400 && cursor !== undefined) redirect(`${basePath}#activity`);
    requestId = error.requestId;
  }

  // Display names for the authors; a failure only turns names into "A former member".
  let actors: Record<string, string> = {};
  if (page !== null) {
    try {
      actors = Object.fromEntries(
        (await listOrgMembers(orgId)).map((member) => [member.userId, member.displayName]),
      );
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
  }

  const latestHref = `${basePath}#activity`;
  const isDeal = source.kind === "deal";

  return (
    <section
      id="activity"
      aria-labelledby="activity-heading"
      className="flex scroll-mt-4 flex-col gap-4"
    >
      <h2 id="activity-heading" className="text-lg font-semibold">
        Activity
      </h2>

      {canWrite ? (
        <LogActivityForm
          orgId={orgId}
          links={activityLinks(source)}
          alsoOn={alsoOn}
          firstPageHref={cursor === undefined ? undefined : latestHref}
        />
      ) : null}

      {page === null ? (
        <p role="alert" className="rounded-xl border border-border p-4 text-sm text-destructive">
          We could not load the activity. Reload the page to try again.
          {requestId === undefined ? "" : ` (Reference: ${requestId})`}
        </p>
      ) : (
        <>
          <ActivityTimeline
            items={page.items}
            actors={actors}
            now={new Date().toISOString()}
            isDeal={isDeal}
          />
          {cursor !== undefined || page.nextCursor !== null ? (
            <nav aria-label="Activity pages" className="flex flex-wrap items-center gap-3">
              {page.nextCursor === null ? null : (
                <Link
                  href={`${basePath}?activityCursor=${encodeURIComponent(page.nextCursor)}#activity`}
                  className={buttonVariants({ variant: "outline", size: "lg" })}
                >
                  Show older activity
                </Link>
              )}
              {cursor === undefined ? null : (
                <Link
                  href={latestHref}
                  className={buttonVariants({ variant: "outline", size: "lg" })}
                >
                  Back to latest
                </Link>
              )}
            </nav>
          ) : null}
        </>
      )}
    </section>
  );
}
