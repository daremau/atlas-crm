"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { importJobSchema } from "@atlas/contracts";
import type { ImportJob } from "@atlas/contracts";
import { Badge } from "@/components/ui/badge";
import {
  IMPORT_STATUS_LABELS,
  IMPORT_STATUS_VARIANTS,
  importCountsSummary,
  isImportRunning,
} from "./format";

async function fetchImport(orgId: string, importId: string): Promise<ImportJob> {
  const res = await fetch(
    `/app/api/organizations/${encodeURIComponent(orgId)}/imports/${encodeURIComponent(importId)}`,
    { cache: "no-store", headers: { Accept: "application/json" } },
  );
  if (!res.ok) throw new Error("Could not refresh the import.");
  return importJobSchema.parse(await res.json());
}

/**
 * Live progress for a running import (CRM-047, D-049): polls the read-only BFF route every 2 s
 * while the job is queued or running, then refreshes the Server Component so the final result
 * (counts, error, reject download) is rendered once by the server.
 */
export function ImportProgress({ orgId, initial }: { orgId: string; initial: ImportJob }) {
  const router = useRouter();
  const { data, isError } = useQuery({
    queryKey: ["org", orgId, "imports", initial.id],
    queryFn: () => fetchImport(orgId, initial.id),
    initialData: initial,
    refetchInterval: (query) =>
      query.state.data !== undefined && isImportRunning(query.state.data.status) ? 2000 : false,
  });

  useEffect(() => {
    if (!isImportRunning(data.status)) router.refresh();
  }, [data.status, router]);

  return (
    <section
      aria-labelledby="import-progress-heading"
      className="flex flex-col gap-2 rounded-xl border border-border p-4"
    >
      <h2 id="import-progress-heading" className="text-lg font-semibold">
        Progress
      </h2>
      <p role="status" aria-live="polite" className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={IMPORT_STATUS_VARIANTS[data.status]}>
          {IMPORT_STATUS_LABELS[data.status]}
        </Badge>
        <span>
          {isImportRunning(data.status)
            ? "The worker is processing this file. This page updates automatically."
            : "The import finished; loading the final result…"}
        </span>
      </p>
      <p className="text-sm text-muted-foreground">{importCountsSummary(data)}</p>
      {isError ? (
        <p role="alert" className="text-sm text-destructive">
          Live updates are unavailable. Reload the page to see the latest status.
        </p>
      ) : null}
    </section>
  );
}
