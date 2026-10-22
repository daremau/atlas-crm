import { z } from "zod";
import { moneyAmountResponseSchema } from "@atlas/contracts";
import { DomainError } from "../errors/domain-error.js";

/**
 * Keyset cursors (D-027, D-038). A cursor is the base64url-encoded JSON of the last item's sort
 * key. It is opaque to clients. Each list ordering has its own typed shape with exactly one decode
 * path, so a cursor minted for one list cannot be replayed against another (strict schemas reject
 * foreign keys).
 */

/** Keyset position for lists ordered by `(name, id)`. */
export interface NameIdCursor {
  name: string;
  id: string;
}

/**
 * Keyset position for lists ordered by `(created_at desc, id desc)`. `createdAt` is the database's
 * own timestamp string at full (microsecond) precision: truncating it to milliseconds would skip
 * or repeat rows that share a millisecond.
 */
export interface CreatedAtIdCursor {
  createdAt: string;
  id: string;
}

const nameIdCursorSchema = z.strictObject({ name: z.string().max(256), id: z.uuid() });
const createdAtIdCursorSchema = z.strictObject({
  createdAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
});

function encode(payload: object): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decode<T>(raw: string, schema: z.ZodType<T>): T {
  try {
    const json: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return schema.parse(json);
  } catch {
    // Anything malformed or tampered with is a 400, never a 500.
    throw new DomainError("VALIDATION_FAILED", {
      detail: "Invalid cursor.",
      errors: [{ path: "cursor", message: "Invalid cursor." }],
    });
  }
}

export function encodeNameIdCursor(cursor: NameIdCursor): string {
  return encode({ name: cursor.name, id: cursor.id });
}

export function decodeNameIdCursor(raw: string): NameIdCursor {
  return decode(raw, nameIdCursorSchema);
}

export function encodeCreatedAtIdCursor(cursor: CreatedAtIdCursor): string {
  return encode({ createdAt: cursor.createdAt, id: cursor.id });
}

export function decodeCreatedAtIdCursor(raw: string): CreatedAtIdCursor {
  return decode(raw, createdAtIdCursorSchema);
}

/**
 * Keyset position for lists with a client-chosen ordering (CRM-016: companies). It records WHICH
 * ordering it belongs to, so the service can refuse (400) a cursor replayed against a different
 * `sort`/`dir`. `value` is the last row's sort column as text: the name itself, or the database's
 * own timestamp string at full microsecond precision (cast back to timestamptz in SQL).
 */
export interface SortedCursor<Sort extends string = string> {
  sort: Sort;
  dir: "asc" | "desc";
  value: string;
  id: string;
}

const sortedCursorSchema = z
  .strictObject({
    sort: z.string().min(1).max(32),
    dir: z.enum(["asc", "desc"]),
    value: z.string().max(256),
    id: z.uuid(),
  })
  // A timestamp sort must carry a parseable timestamp and a value sort an exact money string
  // (deals): the value is cast in SQL, and a bad one would otherwise surface as a database error
  // instead of a 400. The tasks due-date key is +/-infinity for an undated task (CRM-028).
  .refine((cursor) => {
    if (cursor.sort === "name") return true;
    if (cursor.sort === "value") return moneyAmountResponseSchema.safeParse(cursor.value).success;
    if (cursor.sort === "dueAt" && (cursor.value === "infinity" || cursor.value === "-infinity")) {
      return true;
    }
    return z.iso.datetime({ offset: true }).safeParse(cursor.value).success;
  }, "Invalid cursor value");

export function encodeSortedCursor(cursor: SortedCursor): string {
  return encode({ sort: cursor.sort, dir: cursor.dir, value: cursor.value, id: cursor.id });
}

export function decodeSortedCursor(raw: string): SortedCursor {
  return decode(raw, sortedCursorSchema);
}

/**
 * Keyset position for lists ordered by `(occurred_at desc, id desc)` (activities, CRM-026).
 * `occurredAt` is the database's own timestamp string at full microsecond precision.
 */
export interface OccurredAtIdCursor {
  occurredAt: string;
  id: string;
}

const occurredAtIdCursorSchema = z.strictObject({
  occurredAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
});

export function encodeOccurredAtIdCursor(cursor: OccurredAtIdCursor): string {
  return encode({ occurredAt: cursor.occurredAt, id: cursor.id });
}

export function decodeOccurredAtIdCursor(raw: string): OccurredAtIdCursor {
  return decode(raw, occurredAtIdCursorSchema);
}
