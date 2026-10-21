import { z } from "zod";

/**
 * Contract of the read-only contact search route handler (D-049). Shared by the handler and the
 * browser-side query function. Only the fields a picker needs ever leave the server.
 */

/** The popup shows at most this many matches. */
export const CONTACT_SEARCH_LIMIT = 20;
export const CONTACT_SEARCH_MAX_QUERY = 100;

export const contactSearchParamsSchema = z.object({
  orgId: z.uuid(),
  q: z.string().trim().max(CONTACT_SEARCH_MAX_QUERY),
  companyId: z.uuid().optional(),
});

export const contactOptionSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  email: z.string().nullable(),
  companyName: z.string().nullable(),
});

export type ContactOption = z.infer<typeof contactOptionSchema>;

export const contactSearchResponseSchema = z.object({ items: z.array(contactOptionSchema) });

export const contactSearchErrorSchema = z.object({
  error: z.object({ code: z.string(), requestId: z.string().optional() }),
});

export function contactSearchPath(orgId: string, q: string, companyId?: string): string {
  const query = new URLSearchParams();
  if (q !== "") query.set("q", q);
  if (companyId !== undefined) query.set("companyId", companyId);
  const text = query.toString();
  return `/app/api/organizations/${encodeURIComponent(orgId)}/contacts/search${text === "" ? "" : `?${text}`}`;
}
