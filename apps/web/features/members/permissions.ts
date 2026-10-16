/** Display helpers for the members UI. Capability checks live in @atlas/contracts (authz). */

export function initials(displayName: string): string {
  const letters = displayName
    .split(/\s+/)
    .filter((part) => part !== "")
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? "");
  return letters.join("").toUpperCase() || "?";
}
