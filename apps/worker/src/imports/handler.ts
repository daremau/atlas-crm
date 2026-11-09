import type { Logger } from "@atlas/logger";
import type { JobEnvelope } from "@atlas/contracts";
import { importJobPayloadSchema } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import { ImportCsvError, parseContactCsv } from "./csv.js";
import type { ImportJobRecord } from "./job-repository.js";
import { ImportFileMissingError } from "./storage.js";
import { validateContactRow } from "./validation.js";

/** The subset of `ImportJobRepository` the handler needs (tests use a fake). */
export interface ImportJobStore {
  find(organizationId: string, importId: string): Promise<ImportJobRecord | null>;
  markProcessing(organizationId: string, importId: string): Promise<void>;
  updateProgress(
    organizationId: string,
    importId: string,
    progress: { rows: number; failed: number },
  ): Promise<void>;
  markFailed(organizationId: string, importId: string, message: string): Promise<void>;
}

export type OpenImportCsv = (storagePath: string) => Promise<AsyncIterable<Buffer | string>>;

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
 * `import.contacts` consumer (CRM-041): stream the uploaded CSV from Storage, parse it row by row
 * and record the parsed count. User-fixable problems (malformed CSV, missing object) mark the job
 * FAILED with the parser's message and throw `PermanentError`, so BullMQ does not burn attempts on
 * something retrying cannot fix. Transient download/database failures propagate as normal errors.
 *
 * Until validation/persistence arrive (CRM-042 to CRM-044), a parsed job stays PROCESSING with
 * `total_rows`/`processed_rows` set; nothing has been written, so a redelivery re-parsing is safe.
 */
export function makeImportContactsHandler(
  store: ImportJobStore,
  openCsv: OpenImportCsv,
  logger: Logger,
): (envelope: JobEnvelope) => Promise<void> {
  return async (envelope: JobEnvelope): Promise<void> => {
    const payload = importJobPayloadSchema.safeParse(envelope.payload);
    if (!payload.success) {
      throw new PermanentError("import.contacts payload failed contract validation");
    }
    const importId = payload.data.importId;
    const fields: LogFields = {
      operation: "worker.import",
      jobId: envelope.jobId,
      requestId: envelope.requestId,
      organizationId: envelope.organizationId,
      type: envelope.type,
      importId,
    };

    const job = await store.find(envelope.organizationId, importId);
    if (job === null) {
      logger.warn(fields, "Import job not found; acknowledging without retry");
      return;
    }
    if (job.status === "COMPLETED" || job.status === "FAILED") {
      logger.warn({ ...fields, status: job.status }, "Import already finished; acknowledging");
      return;
    }

    await store.markProcessing(envelope.organizationId, importId);
    const startedAt = Date.now();
    try {
      const source = await openCsv(job.storagePath);
      let rows = 0;
      let failed = 0;
      let sinceYield = 0;
      for await (const record of parseContactCsv(source)) {
        rows = record.index;
        // Valid rows are persisted in CRM-044; meanwhile only the counts are recorded.
        if (!validateContactRow(record).ok) failed += 1;
        sinceYield += 1;
        if (sinceYield === YIELD_EVERY_ROWS) {
          sinceYield = 0;
          await yieldToEventLoop();
        }
      }
      await store.updateProgress(envelope.organizationId, importId, { rows, failed });
      logger.info({ ...fields, rows, failed, durationMs: Date.now() - startedAt }, "Import parsed");
    } catch (error) {
      if (error instanceof ImportCsvError || error instanceof ImportFileMissingError) {
        await store.markFailed(envelope.organizationId, importId, error.message);
        logger.warn({ ...fields, err: error }, "Import failed");
        throw new PermanentError(error.message);
      }
      throw error;
    }
  };
}
