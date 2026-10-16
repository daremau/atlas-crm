import { z } from "zod";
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
