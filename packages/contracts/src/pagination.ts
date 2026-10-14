import { z } from "zod";

/** Server-enforced maximum page size for every list endpoint (D-027). */
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;

/**
 * Query string for any paginated list. `cursor` is opaque to clients: pass back the previous
 * page's `nextCursor` unchanged. Query values arrive as strings, hence `coerce`.
 */
export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).max(512).optional(),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;

/** Keyset-paginated response: `nextCursor` is null on the last page (D-027). */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
