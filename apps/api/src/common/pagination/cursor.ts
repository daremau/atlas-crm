import { z } from "zod";
import { DomainError } from "../errors/domain-error.js";

/** Keyset position for lists ordered by `(name, id)` (D-027). */
export interface NameIdCursor {
  name: string;
  id: string;
}

const nameIdCursorSchema = z.strictObject({ name: z.string().max(256), id: z.uuid() });

/** Opaque to clients: base64url-encoded JSON of the last item's sort key. */
export function encodeCursor(cursor: NameIdCursor): string {
  return Buffer.from(JSON.stringify({ name: cursor.name, id: cursor.id }), "utf8").toString(
    "base64url",
  );
}

/**
 * Decodes and validates a client-supplied cursor. Anything malformed or tampered with is a
 * 400 `VALIDATION_FAILED`, never a 500.
 */
export function decodeCursor(raw: string): NameIdCursor {
  try {
    const json: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return nameIdCursorSchema.parse(json);
  } catch {
    throw new DomainError("VALIDATION_FAILED", {
      detail: "Invalid cursor.",
      errors: [{ path: "cursor", message: "Invalid cursor." }],
    });
  }
}
