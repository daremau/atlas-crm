import type { Company } from "@atlas/contracts";

/** A company plus the owner's display name, resolved by the server so the table stays dumb. */
export type CompanyRow = Company & { ownerName: string };

export const UNASSIGNED = "Unassigned";

/** Display name for an owner id: "Unassigned" when none, "Former member" when no longer listed. */
export function ownerName(ownerId: string | null, names: ReadonlyMap<string, string>): string {
  if (ownerId === null) return UNASSIGNED;
  return names.get(ownerId) ?? "Former member";
}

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
