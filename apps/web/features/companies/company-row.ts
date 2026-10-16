import type { Company } from "@atlas/contracts";

/** A company plus the owner's display name, resolved by the server so the table stays dumb. */
export type CompanyRow = Company & { ownerName: string };

/** Only web addresses are linked from the UI (`javascript:` and friends are never rendered as links). */
export function safeWebUrl(value: string | null): string | null {
  if (value === null) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
