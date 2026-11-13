import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { downloadRejectReport } from "@/features/imports/actions";
import { getImport } from "@/features/imports/api";
import {
  IMPORT_STATUS_LABELS,
  IMPORT_STATUS_VARIANTS,
  importCountsSummary,
  isImportRunning,
} from "@/features/imports/format";
import { ImportProgress } from "@/features/imports/progress";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Import · Atlas CRM" };

function timeOrDash(value: string | null): string {
  return value === null
    ? "–"
    : `${new Date(value).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

export default async function ImportDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ importId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { importId } = await params;
  if (!z.uuid().safeParse(importId).success) notFound();
  const query = await searchParams;
  const notice = query["notice"];
  const download = query["download"];
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");

  let job: Awaited<ReturnType<typeof getImport>>;
  try {
    job = await getImport(current.id, importId);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    if (error.status === 404) notFound();
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this import. Please try again."
        retryHref={`/app/imports/${importId}`}
      />
    );
  }

  const running = isImportRunning(job.status);

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <Link
          href="/app/imports"
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          Back to imports
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {job.filename}
          </h1>
          <Badge variant={IMPORT_STATUS_VARIANTS[job.status]}>
            {IMPORT_STATUS_LABELS[job.status]}
          </Badge>
        </div>
        {notice === "created" ? (
          <p role="status" className="text-sm text-muted-foreground">
            Import started. You can leave this page; it keeps running in the background.
          </p>
        ) : null}
        {download === "failed" ? (
          <p role="alert" className="text-sm text-destructive">
            The reject report could not be downloaded. It may have expired; reload and try again.
          </p>
        ) : null}
      </div>

      {running ? <ImportProgress orgId={current.id} initial={job} /> : null}

      <section aria-labelledby="import-summary" className="flex flex-col gap-2">
        <h2 id="import-summary" className="text-lg font-semibold">
          Result
        </h2>
        <p className="text-sm text-muted-foreground">{importCountsSummary(job)}</p>
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-medium">Total rows</dt>
            <dd className="text-muted-foreground">{job.totalRows ?? "Pending"}</dd>
          </div>
          <div>
            <dt className="font-medium">Processed rows</dt>
            <dd className="text-muted-foreground">{job.processedRows}</dd>
          </div>
          <div>
            <dt className="font-medium">Imported contacts</dt>
            <dd className="text-muted-foreground">{job.successfulRows}</dd>
          </div>
          <div>
            <dt className="font-medium">Rejected rows</dt>
            <dd className="text-muted-foreground">{job.failedRows}</dd>
          </div>
          <div>
            <dt className="font-medium">Created</dt>
            <dd className="text-muted-foreground">{timeOrDash(job.createdAt)}</dd>
          </div>
          <div>
            <dt className="font-medium">Started</dt>
            <dd className="text-muted-foreground">{timeOrDash(job.startedAt)}</dd>
          </div>
          <div>
            <dt className="font-medium">Completed</dt>
            <dd className="text-muted-foreground">{timeOrDash(job.completedAt)}</dd>
          </div>
        </dl>
        {job.error === null ? null : (
          <p role="alert" className="text-sm text-destructive">
            {job.error}
          </p>
        )}
      </section>

      {job.rejectPath === null ? (
        <p className="text-sm text-muted-foreground">
          {job.failedRows === 0
            ? "No rows were rejected."
            : "The reject report is not available for this import."}
        </p>
      ) : (
        <form action={downloadRejectReport.bind(null, current.id, job.id)}>
          <Button type="submit" variant="outline" size="lg">
            Download rejected rows (CSV)
          </Button>
        </form>
      )}
    </main>
  );
}
