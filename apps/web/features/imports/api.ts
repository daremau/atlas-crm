import "server-only";
import { importJobPageSchema, importJobSchema, importRejectReportSchema } from "@atlas/contracts";
import type { ImportJob, ImportJobPage, ImportRejectReport } from "@atlas/contracts";
import { apiFetch, apiFetchForm } from "@/lib/api/server";

const importsPath = (orgId: string) => `/api/v1/organizations/${encodeURIComponent(orgId)}/imports`;

export async function listImports(
  orgId: string,
  query: { limit: number; cursor?: string },
): Promise<ImportJobPage> {
  const params = new URLSearchParams({ limit: String(query.limit) });
  if (query.cursor !== undefined) params.set("cursor", query.cursor);
  return apiFetch(`${importsPath(orgId)}?${params.toString()}`, { schema: importJobPageSchema });
}

export async function getImport(orgId: string, importId: string): Promise<ImportJob> {
  return apiFetch(`${importsPath(orgId)}/${encodeURIComponent(importId)}`, {
    schema: importJobSchema,
  });
}

/** Multipart upload through the Server Action; the browser never talks to the API (D-026). */
export async function createImport(orgId: string, formData: FormData): Promise<ImportJob> {
  return apiFetchForm(importsPath(orgId), formData, importJobSchema);
}

export async function getRejectReport(
  orgId: string,
  importId: string,
): Promise<ImportRejectReport> {
  return apiFetch(`${importsPath(orgId)}/${encodeURIComponent(importId)}/reject-report`, {
    schema: importRejectReportSchema,
  });
}
