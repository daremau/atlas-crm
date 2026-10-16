export const UNASSIGNED = "Unassigned";

/** Display name for an owner id: "Unassigned" when none, "Former member" when no longer listed. */
export function ownerName(ownerId: string | null, names: ReadonlyMap<string, string>): string {
  if (ownerId === null) return UNASSIGNED;
  return names.get(ownerId) ?? "Former member";
}
