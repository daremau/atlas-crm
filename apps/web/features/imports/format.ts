import { IMPORT_MAX_FILE_BYTES, IMPORT_MIME_TYPES } from "@atlas/contracts";
import type { ImportJob, ImportStatus } from "@atlas/contracts";

/** UI labels for the import status lifecycle (CRM-047). */
export const IMPORT_STATUS_LABELS: Record<ImportStatus, string> = {
  PENDING: "Queued",
  PROCESSING: "Running",
  COMPLETED: "Completed",
  FAILED: "Failed",
};

export type ImportBadgeVariant = "default" | "secondary" | "outline" | "destructive";

export const IMPORT_STATUS_VARIANTS: Record<ImportStatus, ImportBadgeVariant> = {
  PENDING: "outline",
  PROCESSING: "secondary",
  COMPLETED: "default",
  FAILED: "destructive",
};

export function isImportRunning(status: ImportStatus): boolean {
  return status === "PENDING" || status === "PROCESSING";
}

/** "12 processed · 10 imported · 2 rejected" — the three counters the worker maintains. */
export function importCountsSummary(job: ImportJob): string {
  return `${String(job.processedRows)} processed · ${String(job.successfulRows)} imported · ${String(job.failedRows)} rejected`;
}

/**
 * Client-side pre-check for the upload form. The API repeats every rule (CRM-040) and remains
 * authoritative; this only saves a round trip and gives the user an immediate message.
 */
export function importFileError(file: File | null): string | null {
  if (file === null || file.name === "") return "Choose a CSV file to upload.";
  if (!file.name.toLowerCase().endsWith(".csv")) return "Upload a .csv file.";
  if (file.size === 0) return "The file is empty.";
  if (file.size > IMPORT_MAX_FILE_BYTES) return "Imports are limited to 10 MB.";
  if (file.type !== "") {
    const mime = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!(IMPORT_MIME_TYPES as readonly string[]).includes(mime)) {
      return "Upload a CSV file (text/csv).";
    }
  }
  return null;
}

/** Server Action result for the upload form (kept out of the `use server` module). */
export interface ImportUploadState {
  formError?: string;
  requestId?: string;
}

export const INITIAL_IMPORT_UPLOAD_STATE: ImportUploadState = {};
