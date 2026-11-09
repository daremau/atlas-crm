import { importContactRowSchema } from "@atlas/contracts";
import type { ImportContactRow } from "@atlas/contracts";
import type { ContactCsvRow } from "./csv.js";

export type ContactRowValidation =
  { ok: true; value: ImportContactRow } | { ok: false; reason: string };

/**
 * Validates one parsed CSV row against the shared contacts contract (CRM-042). All problems are
 * reported together, deduplicated, so the reject report (CRM-046) can say everything that is wrong
 * with a row in one line.
 */
export function validateContactRow(row: ContactCsvRow): ContactRowValidation {
  const parsed = importContactRowSchema.safeParse(row.values);
  if (parsed.success) return { ok: true, value: parsed.data };
  const messages = [...new Set(parsed.error.issues.map((issue) => issue.message))];
  return { ok: false, reason: messages.join("; ") };
}
