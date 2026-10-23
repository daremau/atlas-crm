import { z } from "zod";

/**
 * Contract of the read-only deal search route handler (D-049, extended in CRM-029 for the task
 * form's deal picker). Shared by the handler and the browser-side query function. Only the
 * fields a picker needs ever leave the server.
 */

/** The popup shows at most this many matches. */
export const DEAL_SEARCH_LIMIT = 20;
export const DEAL_SEARCH_MAX_QUERY = 100;

export const dealSearchParamsSchema = z.object({
  orgId: z.uuid(),
  q: z.string().trim().max(DEAL_SEARCH_MAX_QUERY),
});

export const dealOptionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  archived: z.boolean(),
});

export type DealOption = z.infer<typeof dealOptionSchema>;

export const dealSearchResponseSchema = z.object({ items: z.array(dealOptionSchema) });

export const dealSearchErrorSchema = z.object({
  error: z.object({ code: z.string(), requestId: z.string().optional() }),
});

export function dealSearchPath(orgId: string, q: string): string {
  const query = q === "" ? "" : `?${new URLSearchParams({ q }).toString()}`;
  return `/app/api/organizations/${encodeURIComponent(orgId)}/deals/search${query}`;
}
