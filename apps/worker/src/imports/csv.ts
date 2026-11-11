import { Readable } from "node:stream";
import { CsvError, parse } from "csv-parse";

/**
 * Streaming contact CSV parser (CRM-041, plan sections 29/30). The input is consumed incrementally
 * through `csv-parse` and rows are yielded one at a time, so memory stays bounded by the parser's
 * buffers rather than the file size. Header aliases are documented in the README; a header cell
 * that matches no alias is ignored, and a file with no recognisable column is an error rather than
 * an empty import.
 */

export const IMPORT_COLUMNS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "jobTitle",
  "companyName",
] as const;

export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export interface ContactCsvRow {
  /** The file line where the record ends (header is line 1), for reject reports. */
  row: number;
  /** 1-based data-row number (the header is not counted). */
  index: number;
  values: Record<ImportColumn, string | null>;
}

export class ImportCsvError extends Error {
  override readonly name = "ImportCsvError";
}

/** Every accepted spelling per canonical column (compared after `normalizeHeader`). */
const HEADER_ALIASES: Record<ImportColumn, readonly string[]> = {
  firstName: ["first_name", "firstname", "first name", "given name", "given_name"],
  lastName: ["last_name", "lastname", "last name", "surname", "family name", "family_name"],
  email: ["email", "e-mail", "email address", "email_address", "mail"],
  phone: ["phone", "phone number", "phone_number", "telephone", "tel", "mobile"],
  jobTitle: ["job_title", "jobtitle", "job title", "title", "position", "role"],
  companyName: [
    "company_name",
    "companyname",
    "company name",
    "company",
    "organization",
    "organisation",
    "account",
  ],
};

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replaceAll("_", " ").replaceAll("-", " ").replace(/\s+/g, " ");
}

const ALIAS_TO_COLUMN = new Map<string, ImportColumn>(
  IMPORT_COLUMNS.flatMap((column) =>
    HEADER_ALIASES[column].map((alias) => [normalizeHeader(alias), column] as const),
  ),
);

function emptyValues(): Record<ImportColumn, string | null> {
  return {
    firstName: null,
    lastName: null,
    email: null,
    phone: null,
    jobTitle: null,
    companyName: null,
  };
}

function mapHeader(record: string[]): (ImportColumn | null)[] {
  const seen = new Set<ImportColumn>();
  const mapping = record.map((cell) => {
    const column = ALIAS_TO_COLUMN.get(normalizeHeader(cell));
    if (column === undefined) return null;
    if (seen.has(column)) {
      throw new ImportCsvError(`The column "${cell.trim()}" appears twice in the header.`);
    }
    seen.add(column);
    return column;
  });
  if (seen.size === 0) {
    throw new ImportCsvError(
      "The CSV header needs at least one of: first_name, last_name, email, phone, job_title, company_name (or a documented alias).",
    );
  }
  return mapping;
}

function malformed(error: CsvError): ImportCsvError {
  const lines: unknown = error["lines"];
  const at = typeof lines === "number" ? ` at line ${String(lines)}` : "";
  return new ImportCsvError(`Malformed CSV${at}: ${error.message}`);
}

/**
 * Parses `source` (a Node stream or any async iterable of chunks) into contact rows. Throws
 * `ImportCsvError` for anything the user can fix (empty file, unknown header, bad quoting,
 * inconsistent column counts); stream/network failures propagate unchanged so the job retries.
 */
export async function* parseContactCsv(
  source: AsyncIterable<Buffer | string>,
): AsyncGenerator<ContactCsvRow> {
  const parser = parse({
    bom: true,
    trim: true,
    skip_empty_lines: true,
    info: true,
    // Inconsistent field counts are a malformed file, not something to guess around.
    relax_column_count: false,
    // One record may buffer up to this many bytes (CRM-059, D-100): ~50x any legitimate row
    // (six short fields) while far below the 10 MiB file cap, so a multi-megabyte field fails
    // fast with a user-fixable error instead of ballooning per-record memory. Exceeding raises
    // CsvError, which `malformed()` below turns into ImportCsvError (FAILED, no retry).
    max_record_size: 1048576,
  });
  const input = source instanceof Readable ? source : Readable.from(source);
  // `pipe` does not forward source errors; without this a download/generator failure would emit
  // an unhandled error and the parser would wait forever.
  input.on("error", (error: Error) => parser.destroy(error));
  input.pipe(parser);

  let mapping: (ImportColumn | null)[] | undefined;
  let index = 0;
  try {
    // `info: true` yields `{ record, info }`; the types describe the record only.
    for await (const chunk of parser as AsyncIterable<{
      record: string[];
      info: { lines: number };
    }>) {
      const { record, info } = chunk;
      if (mapping === undefined) {
        mapping = mapHeader(record);
        continue;
      }
      const values = emptyValues();
      record.forEach((value, rowIndex) => {
        const column = mapping?.[rowIndex];
        if (column !== undefined && column !== null) {
          values[column] = value === "" ? null : value;
        }
      });
      index += 1;
      yield { row: info.lines, index, values };
    }
  } catch (error) {
    if (error instanceof ImportCsvError) throw error;
    if (error instanceof CsvError) throw malformed(error);
    throw error;
  }

  if (mapping === undefined) {
    throw new ImportCsvError("The CSV is empty.");
  }
}
