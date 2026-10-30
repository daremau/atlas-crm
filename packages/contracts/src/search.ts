import { z } from "zod";

/**
 * Global search (CRM-030, D-072): one query across companies, contacts and deals, answered with
 * grouped, per-type-capped results for the `⌘K` palette. The query rules mirror the list `q`
 * params (trimmed, at most 100 characters); `%`, `_` and `\` are literal characters, escaped
 * once in the repository before the `ilike` match, exactly like the `list_*` RPCs.
 */
export const GLOBAL_SEARCH_MAX_QUERY = 100;
export const GLOBAL_SEARCH_DEFAULT_LIMIT = 5;
export const GLOBAL_SEARCH_MAX_LIMIT = 10;

export const globalSearchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1, "Enter something to search for")
    .max(GLOBAL_SEARCH_MAX_QUERY, "Search text must be 100 characters or fewer"),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(GLOBAL_SEARCH_MAX_LIMIT)
    .default(GLOBAL_SEARCH_DEFAULT_LIMIT),
});

export type GlobalSearchQuery = z.infer<typeof globalSearchQuerySchema>;

/** A company hit: only what the palette shows (id for the link, name, domain subtitle). */
export const globalSearchCompanySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  domain: z.string().nullable(),
});

export type GlobalSearchCompany = z.infer<typeof globalSearchCompanySchema>;

/** A contact hit: display name plus the email subtitle. */
export const globalSearchContactSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  email: z.string().nullable(),
});

export type GlobalSearchContact = z.infer<typeof globalSearchContactSchema>;

/** A deal hit: id for the link plus the name. */
export const globalSearchDealSchema = z.object({
  id: z.uuid(),
  name: z.string(),
});

export type GlobalSearchDeal = z.infer<typeof globalSearchDealSchema>;

/** Grouped hits, each group already capped at the requested per-group limit. */
export const globalSearchResponseSchema = z.object({
  companies: z.array(globalSearchCompanySchema),
  contacts: z.array(globalSearchContactSchema),
  deals: z.array(globalSearchDealSchema),
});

export type GlobalSearchResponse = z.infer<typeof globalSearchResponseSchema>;
