import { normalizeMoney } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";

/**
 * Bridges a `numeric(14,2)` deal value read through PostgREST into a decimal string (CRM-051).
 * PostgREST returns `numeric` as a JSON number, but money must never be compared as a float
 * (D-053): every `numeric(14,2)` value has at most 14 significant digits, well within float64's
 * ~16-digit round-trip fidelity, so `String(value)` reproduces the stored decimal exactly and
 * everything after that is pure-string handling. Anything that is not a finite non-negative
 * number (or that stringifies outside plain decimal form) is a corrupt read: retrying cannot
 * fix it, hence `PermanentError`.
 */
export function dealValueToMoney(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new PermanentError("Deal value is not a usable amount");
  }
  const text = String(value);
  if (!/^\d+(\.\d+)?$/.test(text)) {
    throw new PermanentError("Deal value is not in plain decimal form");
  }
  return normalizeMoney(text);
}
