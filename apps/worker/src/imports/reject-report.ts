import { PassThrough } from "node:stream";
import type { Readable } from "node:stream";
import type { ImportColumn } from "./csv.js";

/**
 * `rejected-rows.csv` writer (CRM-046). Rows are streamed into a `PassThrough` that is uploaded as
 * they arrive, so the reject list never has to fit in memory. The upload starts on the first
 * rejected row: an import with no rejects creates no object.
 *
 * Every cell is escaped against spreadsheet formula injection (plan section 32): a value whose
 * first character is `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading apostrophe.
 * That is done before CSV quoting, so the apostrophe stays in the cell when Excel/Sheets read it.
 */

export const REJECT_REPORT_COLUMNS = [
  "row",
  "reason",
  "first_name",
  "last_name",
  "email",
  "phone",
  "job_title",
  "company_name",
] as const;

export interface RejectedRow {
  /** The file line the row came from (header is line 1). */
  row: number;
  reason: string;
  values: Record<ImportColumn, string | null>;
}

const FORMULA_INITIALS = new Set([0x3d, 0x2b, 0x2d, 0x40, 0x09, 0x0d]); // = + - @ tab CR

/** Prefixes a formula-looking value, then quotes it for CSV. Null becomes an empty cell. */
export function sanitizeRejectCell(value: string | null): string {
  if (value === null) return "";
  const first = value.codePointAt(0);
  const safe = first !== undefined && FORMULA_INITIALS.has(first) ? `'${value}` : value;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function rejectReportLine(row: RejectedRow): string {
  const values = row.values;
  return [
    String(row.row),
    row.reason,
    values.firstName,
    values.lastName,
    values.email,
    values.phone,
    values.jobTitle,
    values.companyName,
  ]
    .map((value) => sanitizeRejectCell(value))
    .join(",");
}

export interface RejectReportWriter {
  add(row: RejectedRow): void;
  /** Ends the stream, waits for the upload and reports whether an object was written. */
  finish(): Promise<boolean>;
  /** Destroys a partially written report; safe when nothing was written. */
  abort(): Promise<void>;
}

export interface RejectReportWriterOptions {
  /** Uploads the stream (the repository sets the bucket, path, content type and upsert). */
  upload: (body: Readable) => Promise<void>;
}

const HEADER = `${REJECT_REPORT_COLUMNS.join(",")}\n`;

export function createRejectReportWriter(options: RejectReportWriterOptions): RejectReportWriter {
  const stream = new PassThrough();
  let started = false;
  let aborted = false;
  let uploadPromise: Promise<void> | undefined;

  const start = (): void => {
    if (started) return;
    started = true;
    stream.write(HEADER);
    uploadPromise = options.upload(stream);
  };

  return {
    add(row: RejectedRow): void {
      if (aborted) return;
      start();
      stream.write(`${rejectReportLine(row)}\n`);
    },
    async finish(): Promise<boolean> {
      if (!started || aborted) {
        stream.end();
        return false;
      }
      stream.end();
      await uploadPromise;
      return true;
    },
    abort(): Promise<void> {
      aborted = true;
      stream.destroy();
      // Never block on an aborted upload: a wedged transport must not hold the job hostage.
      void uploadPromise?.catch(() => undefined);
      return Promise.resolve();
    },
  };
}
