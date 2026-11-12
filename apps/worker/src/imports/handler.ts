import type { Readable } from "node:stream";
import type { Logger } from "@atlas/logger";
import type { ImportContactRow, JobEnvelope } from "@atlas/contracts";
import { importJobPayloadSchema } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import { createMetrics } from "@atlas/tracing";
import type { AtlasMetrics } from "@atlas/tracing";
import { ImportCsvError, parseContactCsv } from "./csv.js";
import type { ImportJobRecord } from "./job-repository.js";
import { rejectReportPath } from "./job-repository.js";
import { createRejectReportWriter } from "./reject-report.js";
import { ImportFileMissingError } from "./storage.js";
import { validateContactRow } from "./validation.js";

/** The subset of `ImportJobRepository` the handler needs (tests use a fake). */
export interface ImportJobStore {
  find(organizationId: string, importId: string): Promise<ImportJobRecord | null>;
  markProcessing(organizationId: string, importId: string): Promise<void>;
  updateProgress(
    organizationId: string,
    importId: string,
    progress: { rows: number; failed: number; successful: number },
  ): Promise<void>;
  markCompleted(
    organizationId: string,
    importId: string,
    progress: {
      rows: number;
      failed: number;
      successful: number;
      rejectPath: string | null;
    },
  ): Promise<void>;
  findExistingEmails(organizationId: string, emails: string[]): Promise<Set<string>>;
  insertBatch(
    organizationId: string,
    importId: string,
    rows: ImportContactRow[],
  ): Promise<{ inserted: number; skipped: number }>;
  markFailed(organizationId: string, importId: string, message: string): Promise<void>;
  uploadRejectReport(organizationId: string, importId: string, body: Readable): Promise<void>;
  removeRejectReport(organizationId: string, importId: string): Promise<void>;
}

export type OpenImportCsv = (storagePath: string) => Promise<AsyncIterable<Buffer | string>>;

/** Reject reason for both in-file and existing duplicates (CRM-043); written by CRM-046. */
export const DUPLICATE_EMAIL_REASON = "duplicate email";

/** Rows per duplicate lookup (and, from CRM-044, per insert): one round trip per batch. */
export const IMPORT_BATCH_SIZE = 500;

/** Let the event loop (and V8's incremental GC) run between row batches (CRM-042 measurement). */
const YIELD_EVERY_ROWS = 1000;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

interface LogFields {
  operation: "worker.import";
  jobId: string;
  requestId: string;
  organizationId: string;
  type: string;
  importId: string;
}

/**
 * `import.contacts` consumer (CRM-041 to CRM-043): stream the uploaded CSV from Storage, parse and
 * validate row by row, and reject duplicates — in-file (a `Set` of normalized emails already seen)
 * and existing (one `find_import_duplicates` RPC per 500-row batch, active contacts only). Nothing
 * is written yet; CRM-044 inserts the accepted batches and CRM-046 writes the reject report.
 *
 * User-fixable problems (malformed CSV, missing object) mark the job FAILED with the parser's
 * message and throw `PermanentError`, so BullMQ does not burn attempts on something retrying
 * cannot fix. Transient download/database failures propagate as normal errors.
 */
export function makeImportContactsHandler(
  store: ImportJobStore,
  openCsv: OpenImportCsv,
  logger: Logger,
  importMetrics: AtlasMetrics = createMetrics(),
): (envelope: JobEnvelope) => Promise<void> {
  return async (envelope: JobEnvelope): Promise<void> => {
    const payload = importJobPayloadSchema.safeParse(envelope.payload);
    if (!payload.success) {
      throw new PermanentError("import.contacts payload failed contract validation");
    }
    const importId = payload.data.importId;
    const organizationId = envelope.organizationId;
    const fields: LogFields = {
      operation: "worker.import",
      jobId: envelope.jobId,
      requestId: envelope.requestId,
      organizationId,
      type: envelope.type,
      importId,
    };

    const job = await store.find(organizationId, importId);
    if (job === null) {
      logger.warn(fields, "Import job not found; acknowledging without retry");
      return;
    }
    if (job.status === "COMPLETED" || job.status === "FAILED") {
      logger.warn({ ...fields, status: job.status }, "Import already finished; acknowledging");
      return;
    }

    await store.markProcessing(organizationId, importId);
    const startedAt = Date.now();
    const report = createRejectReportWriter({
      upload: (body) => store.uploadRejectReport(organizationId, importId, body),
    });
    try {
      const source = await openCsv(job.storagePath);
      let rows = 0;
      let failed = 0;
      let successful = 0;
      let sinceYield = 0;
      let sinceProgress = 0;
      const seenEmails = new Set<string>();
      let pending: { line: number; value: ImportContactRow }[] = [];

      const flush = async (): Promise<void> => {
        if (pending.length === 0) return;
        const emails = pending.flatMap((row) =>
          row.value.email === null ? [] : [row.value.email],
        );
        const existing =
          emails.length === 0
            ? new Set<string>()
            : await store.findExistingEmails(organizationId, emails);
        const accepted: { line: number; value: ImportContactRow }[] = [];
        for (const row of pending) {
          if (row.value.email !== null && existing.has(row.value.email)) {
            // Never overwrite an existing contact; the report records the line and reason.
            failed += 1;
            report.add({
              row: row.line,
              reason: DUPLICATE_EMAIL_REASON,
              values: row.value,
            });
          } else {
            accepted.push(row);
          }
        }
        pending = [];
        if (accepted.length > 0) {
          const result = await store.insertBatch(
            organizationId,
            importId,
            accepted.map((row) => row.value),
          );
          successful += result.inserted;
          // A row that raced in after our lookup is skipped by the unique index; count it as a
          // duplicate rejection and record it in the report (re-check only when it happened).
          failed += result.skipped;
          if (result.skipped > 0) {
            const racedEmails = accepted.flatMap((row) =>
              row.value.email === null ? [] : [row.value.email],
            );
            const nowExisting =
              racedEmails.length === 0
                ? new Set<string>()
                : await store.findExistingEmails(organizationId, racedEmails);
            for (const row of accepted) {
              if (row.value.email !== null && nowExisting.has(row.value.email)) {
                report.add({
                  row: row.line,
                  reason: DUPLICATE_EMAIL_REASON,
                  values: row.value,
                });
              }
            }
          }
        }
      };

      for await (const record of parseContactCsv(source)) {
        rows = record.index;
        const validated = validateContactRow(record);
        if (!validated.ok) {
          failed += 1;
          report.add({ row: record.row, reason: validated.reason, values: record.values });
        } else if (validated.value.email !== null && seenEmails.has(validated.value.email)) {
          failed += 1; // duplicate within the file, before it ever reaches the database
          report.add({
            row: record.row,
            reason: DUPLICATE_EMAIL_REASON,
            values: validated.value,
          });
        } else {
          if (validated.value.email !== null) seenEmails.add(validated.value.email);
          pending.push({ line: record.row, value: validated.value });
          if (pending.length >= IMPORT_BATCH_SIZE) await flush();
        }
        sinceYield += 1;
        if (sinceYield === YIELD_EVERY_ROWS) {
          sinceYield = 0;
          await yieldToEventLoop();
        }
        sinceProgress += 1;
        if (sinceProgress === IMPORT_BATCH_SIZE) {
          // Publish cumulative progress every 500 processed rows, after pending inserts land, so
          // a poll of GET /imports/:id sees a coherent state mid-import (CRM-045).
          sinceProgress = 0;
          await flush();
          await store.updateProgress(organizationId, importId, { rows, failed, successful });
        }
      }
      await flush();
      const wroteReport = await report.finish();
      await store.markCompleted(organizationId, importId, {
        rows,
        failed,
        successful,
        rejectPath: wroteReport ? rejectReportPath(organizationId, importId) : null,
      });
      // Settled rows only; failed jobs record nothing (their row counts are unknown) (CRM-064).
      importMetrics.importRows.add(successful, { outcome: "inserted" });
      importMetrics.importRows.add(failed, { outcome: "rejected" });
      logger.info(
        { ...fields, rows, failed, successful, durationMs: Date.now() - startedAt },
        "Import parsed",
      );
    } catch (error) {
      await report.abort();
      if (error instanceof ImportCsvError || error instanceof ImportFileMissingError) {
        await store.markFailed(organizationId, importId, error.message);
        try {
          await store.removeRejectReport(organizationId, importId);
        } catch (cleanupError) {
          logger.warn({ ...fields, err: cleanupError }, "Failed to remove a partial reject report");
        }
        logger.warn({ ...fields, err: error }, "Import failed");
        throw new PermanentError(error.message);
      }
      throw error;
    }
  };
}
