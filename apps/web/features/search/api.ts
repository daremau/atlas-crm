import "server-only";
import { globalSearchResponseSchema } from "@atlas/contracts";
import type { GlobalSearchResponse } from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";

const searchPath = (orgId: string) => `/api/v1/organizations/${encodeURIComponent(orgId)}/search`;

/** Grouped global-search hits for the command palette BFF route (active records only). */
export async function searchGlobal(
  orgId: string,
  q: string,
  limit: number,
): Promise<GlobalSearchResponse> {
  const query = new URLSearchParams({ q, limit: String(limit) });
  return apiFetch(`${searchPath(orgId)}?${query.toString()}`, {
    schema: globalSearchResponseSchema,
  });
}
