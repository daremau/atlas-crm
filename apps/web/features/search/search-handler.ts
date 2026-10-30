import { globalSearchResponseSchema } from "@atlas/contracts";
import type { GlobalSearchResponse } from "@atlas/contracts";
import { ApiError } from "@/lib/api/errors";
import { GLOBAL_SEARCH_LIMIT, globalSearchParamsSchema } from "./search";

/** The API call this handler needs; injected so it is testable. */
export type FetchGlobalSearch = (
  orgId: string,
  q: string,
  limit: number,
) => Promise<GlobalSearchResponse>;

const HEADERS = { "Cache-Control": "private, no-store" } as const;

function failure(status: number, code: string, requestId?: string): Response {
  return Response.json(
    { error: { code, ...(requestId === undefined ? {} : { requestId }) } },
    { status, headers: HEADERS },
  );
}

/**
 * Read-only BFF handler for the command palette (D-049). Input is validated with Zod and the
 * answer is re-validated against the contract before it reaches the browser, so a confused API
 * becomes a 502 instead of a leak. A failed API call becomes `{ error: { code, requestId } }`
 * with the same status. The raw API body and any stack never reach the browser.
 */
export async function handleGlobalSearch(
  input: { orgId: string; q: string | null },
  fetchSearch: FetchGlobalSearch,
): Promise<Response> {
  const parsed = globalSearchParamsSchema.safeParse({ orgId: input.orgId, q: input.q ?? "" });
  if (!parsed.success) return failure(400, "VALIDATION_FAILED");

  let results: GlobalSearchResponse;
  try {
    const answer = await fetchSearch(parsed.data.orgId, parsed.data.q, GLOBAL_SEARCH_LIMIT);
    const checked = globalSearchResponseSchema.safeParse(answer);
    if (!checked.success) {
      return failure(502, "NETWORK_ERROR");
    }
    results = checked.data;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // Status 0 is "no response at all"; a 2xx here means the API sent a body we could not read.
    const status = error.status >= 400 && error.status <= 599 ? error.status : 502;
    return failure(status, error.code, error.requestId);
  }

  return Response.json(results, { headers: HEADERS });
}
