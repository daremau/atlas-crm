import type { Contact } from "@atlas/contracts";

/** A contact plus the owner's display name, resolved by the server so the table stays dumb. */
export type ContactRow = Contact & { ownerName: string };

/**
 * A dialable number: an optional leading `+`, then only digits and the separators people write
 * (spaces, dashes, dots, parentheses), with 7 to 15 digits (E.164 allows at most 15). Anything
 * else (letters, `ext.`, a `javascript:` URL) stays plain text.
 */
const DIALABLE = /^\+?[0-9 ().-]+$/;
const MIN_DIGITS = 7;
const MAX_DIGITS = 15;

/** `tel:` link for a phone number, or `null` when it holds anything else (never a `javascript:`). */
export function telHref(phone: string | null): string | null {
  if (phone === null) return null;
  const trimmed = phone.trim();
  if (!DIALABLE.test(trimmed)) return null;
  const digits = trimmed.replaceAll(/\D/g, "");
  if (digits.length < MIN_DIGITS || digits.length > MAX_DIGITS) return null;
  // The link carries only the leading `+` and the digits.
  return `tel:${trimmed.startsWith("+") ? "+" : ""}${digits}`;
}

/** `mailto:` link; the address is percent-encoded so `?`, `&` and `#` cannot add headers. */
export function mailtoHref(email: string | null): string | null {
  if (email === null) return null;
  return `mailto:${encodeURIComponent(email).replace("%40", "@")}`;
}
