import type { Contact } from "@atlas/contracts";

/** A contact plus the owner's display name, resolved by the server so the table stays dumb. */
export type ContactRow = Contact & { ownerName: string };

/** Only digits, `+` (first), spaces and dashes make a dialable number; anything else stays text. */
const DIALABLE = /^\+?[0-9][0-9 -]*$/;

/** `tel:` link for a phone number, or `null` when it holds anything else (never a `javascript:`). */
export function telHref(phone: string | null): string | null {
  if (phone === null) return null;
  const trimmed = phone.trim();
  if (!DIALABLE.test(trimmed)) return null;
  return `tel:${trimmed.replaceAll(/[ -]/g, "")}`;
}

/** `mailto:` link; the address is percent-encoded so `?`, `&` and `#` cannot add headers. */
export function mailtoHref(email: string | null): string | null {
  if (email === null) return null;
  return `mailto:${encodeURIComponent(email).replace("%40", "@")}`;
}
