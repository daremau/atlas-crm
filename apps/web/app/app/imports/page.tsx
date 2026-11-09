import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { ListPagination } from "@/components/list-parts";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { listImports } from "@/features/imports/api";
import {
  IMPORT_STATUS_LABELS,
  IMPORT_STATUS_VARIANTS,
  importCountsSummary,
} from "@/features/imports/format";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Imports · Atlas CRM" };

const PAGE_SIZE = 25;

function cursorOf(raw: Record<string, string | string[] | undefined>): string | undefined {
  const value = raw["cursor"];
  return typeof value === "string" && value !== "" ? value : undefined;
}

export default async function ImportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const cursor = cursorOf(await searchParams);
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const href = (nextCursor?: string) =>
    nextCursor === undefined
      ? "/app/imports"
      : `/app/imports?cursor=${encodeURIComponent(nextCursor)}`;

  let page: Awaited<ReturnType<typeof listImports>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [page, membership] = await Promise.all([
      listImports(current.id, {
        limit: PAGE_SIZE,
        ...(cursor === undefined ? {} : { cursor }),
      }),
      getCurrentMembership(),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    if (error.status === 400 && cursor !== undefined) redirect("/app/imports");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load the imports. Please try again."
        retryHref={href(cursor)}
      />
    );
  }

  const canWrite = membership !== null && can(membership.capabilities, "imports.write");
  const empty = page.items.length === 0 && cursor === undefined;
  const createLink = (
    <Link href="/app/imports/new" className={buttonVariants({ size: "lg" })}>
      New import
    </Link>
  );

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-4xl flex-1 flex-col gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Imports</h1>
        {canWrite && !empty ? createLink : null}
      </div>

      {empty ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6">
          <h2 className="text-lg font-semibold">No imports yet</h2>
          <p className="text-sm text-muted-foreground">
            {canWrite
              ? "Upload a contacts CSV; the worker validates and imports it in the background."
              : "Imports started by your teammates appear here."}
          </p>
          {canWrite ? createLink : null}
        </div>
      ) : page.items.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6">
          <h2 className="text-lg font-semibold">No more imports</h2>
          <Link href="/app/imports" className="text-sm font-medium underline underline-offset-4">
            Back to first page
          </Link>
        </div>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            Showing {page.items.length} {page.items.length === 1 ? "import" : "imports"}
            {page.nextCursor === null ? "" : "; more are available"}.
          </p>
          <ul className="flex flex-col gap-3">
            {page.items.map((job) => (
              <li key={job.id} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/app/imports/${job.id}`}
                    className="min-h-10 text-base font-medium underline-offset-4 hover:underline"
                  >
                    {job.filename}
                  </Link>
                  <Badge variant={IMPORT_STATUS_VARIANTS[job.status]}>
                    {IMPORT_STATUS_LABELS[job.status]}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">{importCountsSummary(job)}</p>
                <p className="text-sm text-muted-foreground">
                  Started{" "}
                  <time dateTime={job.createdAt} suppressHydrationWarning>
                    {new Date(job.createdAt).toISOString().replace("T", " ").slice(0, 16)} UTC
                  </time>
                </p>
              </li>
            ))}
          </ul>
          <ListPagination
            label="Imports"
            hint={`${String(page.items.length)} on this page`}
            firstHref="/app/imports"
            nextHref={page.nextCursor === null ? null : href(page.nextCursor)}
            onLaterPage={cursor !== undefined}
          />
        </>
      )}
    </main>
  );
}
