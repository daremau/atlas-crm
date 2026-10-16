import { z } from "zod";

/**
 * Contract of the read-only company search route handler (D-049). Shared by the handler and the
 * browser-side query function. Only the fields a picker needs ever leave the server.
 */

/** The popup shows at most this many matches. */
export const COMPANY_SEARCH_LIMIT = 20;
export const COMPANY_SEARCH_MAX_QUERY = 100;

export const companySearchParamsSchema = z.object({
  orgId: z.uuid(),
  q: z.string().trim().max(COMPANY_SEARCH_MAX_QUERY),
});

export const companyOptionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  archived: z.boolean(),
});

export type CompanyOption = z.infer<typeof companyOptionSchema>;

export const companySearchResponseSchema = z.object({ items: z.array(companyOptionSchema) });

export const companySearchErrorSchema = z.object({
  error: z.object({ code: z.string(), requestId: z.string().optional() }),
});

export function companySearchPath(orgId: string, q: string): string {
  const query = q === "" ? "" : `?${new URLSearchParams({ q }).toString()}`;
  return `/app/api/organizations/${encodeURIComponent(orgId)}/companies/search${query}`;
}
