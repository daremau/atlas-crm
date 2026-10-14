import type { Organization } from "@atlas/contracts";

/**
 * Name of the cookie that remembers which organization the user last picked (D-028).
 *
 * It is a UX convenience only: it is never trusted for authorization. The API checks membership
 * on every request, so a forged or stale value can at worst select an organization the user does
 * not belong to, which `resolveCurrentOrganization` ignores.
 */
export const ORG_COOKIE = "atlas_org";

/**
 * Picks the current organization: the one named by the cookie if the caller belongs to it,
 * otherwise the first one. `null` only when the caller has no organizations.
 */
export function resolveCurrentOrganization(
  orgs: readonly Organization[],
  cookieValue: string | undefined,
): Organization | null {
  if (cookieValue !== undefined) {
    const match = orgs.find((org) => org.id === cookieValue);
    if (match !== undefined) return match;
  }
  return orgs[0] ?? null;
}
