import { ApiError } from "@/lib/api/errors";
import { DEAL_SEARCH_LIMIT, dealSearchParamsSchema } from "./search";
import type { DealOption } from "./search";

/** The slice of the API's deal page this handler needs; injected so it is testable. */
export type FetchDealNames = (
  orgId: string,
  q: string,
  limit: number,
) => Promise<{ items: { id: string; name: string; archivedAt: string | null }[] }>;

const HEADERS = { "Cache-Control": "private, no-store" } as const;

function failure(status: number, code: string, requestId?: string): Response {
  return Response.json(
    { error: { code, ...(requestId === undefined ? {} : { requestId }) } },
    { status, headers: HEADERS },
  );
}

/**
 * Read-only BFF handler for the deal combobox (D-049). Input is validated with Zod, the answer
 * carries only `{ id, name, archived }`, and a failed API call becomes `{ error: { code,
 * requestId } }` with the same status. The raw API body and any stack never reach the browser.
 */
export async function handleDealSearch(
  input: { orgId: string; q: string | null },
  fetchDeals: FetchDealNames,
): Promise<Response> {
  const parsed = dealSearchParamsSchema.safeParse({ orgId: input.orgId, q: input.q ?? "" });
  if (!parsed.success) return failure(400, "VALIDATION_FAILED");

  let page: Awaited<ReturnType<FetchDealNames>>;
  try {
    page = await fetchDeals(parsed.data.orgId, parsed.data.q, DEAL_SEARCH_LIMIT);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // Status 0 is "no response at all"; a 2xx here means the API sent a body we could not read.
    const status = error.status >= 400 && error.status <= 599 ? error.status : 502;
    return failure(status, error.code, error.requestId);
  }

  const items: DealOption[] = page.items.slice(0, DEAL_SEARCH_LIMIT).map((deal) => ({
    id: deal.id,
    name: deal.name,
    archived: deal.archivedAt !== null,
  }));
  return Response.json({ items }, { headers: HEADERS });
}
