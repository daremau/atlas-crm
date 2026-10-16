import { ApiError } from "@/lib/api/errors";
import { COMPANY_SEARCH_LIMIT, companySearchParamsSchema } from "./search";
import type { CompanyOption } from "./search";

/** The slice of the API's company page this handler needs; injected so it is testable. */
export type FetchCompanyNames = (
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
 * Read-only BFF handler for the company combobox (D-049). Input is validated with Zod, the answer
 * carries only `{ id, name, archived }`, and a failed API call becomes `{ error: { code,
 * requestId } }` with the same status. The raw API body and any stack never reach the browser.
 */
export async function handleCompanySearch(
  input: { orgId: string; q: string | null },
  fetchCompanies: FetchCompanyNames,
): Promise<Response> {
  const parsed = companySearchParamsSchema.safeParse({ orgId: input.orgId, q: input.q ?? "" });
  if (!parsed.success) return failure(400, "VALIDATION_FAILED");

  let page: Awaited<ReturnType<FetchCompanyNames>>;
  try {
    page = await fetchCompanies(parsed.data.orgId, parsed.data.q, COMPANY_SEARCH_LIMIT);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // Status 0 is "no response at all"; a 2xx here means the API sent a body we could not read.
    const status = error.status >= 400 && error.status <= 599 ? error.status : 502;
    return failure(status, error.code, error.requestId);
  }

  const items: CompanyOption[] = page.items.slice(0, COMPANY_SEARCH_LIMIT).map((company) => ({
    id: company.id,
    name: company.name,
    archived: company.archivedAt !== null,
  }));
  return Response.json({ items }, { headers: HEADERS });
}
