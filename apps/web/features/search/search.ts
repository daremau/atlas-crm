import { z } from "zod";

/**
 * Contract of the read-only global search route handler (D-049, extended in CRM-030 for the
 * command palette). Shared by the handler and the browser-side query function. Only the fields
 * the palette shows ever leave the server; the answer shape is the API's
 * `globalSearchResponseSchema` unchanged.
 */

/** The palette asks for this many hits per group (the API maximum is 10). */
export const GLOBAL_SEARCH_LIMIT = 5;
export const GLOBAL_SEARCH_MAX_QUERY = 100;

export const globalSearchParamsSchema = z.object({
  orgId: z.uuid(),
  q: z.string().trim().min(1).max(GLOBAL_SEARCH_MAX_QUERY),
});

export function globalSearchPath(orgId: string, q: string): string {
  return `/app/api/organizations/${encodeURIComponent(orgId)}/search?${new URLSearchParams({ q }).toString()}`;
}
