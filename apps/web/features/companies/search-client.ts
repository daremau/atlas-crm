import { companySearchPath, companySearchResponseSchema } from "./search";
import type { CompanyOption } from "./search";

/** A failed company search; carries nothing from the server beyond a short code. */
export class CompanySearchError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CompanySearchError";
  }
}

/**
 * Browser-side query function of the company combobox. It calls our own read-only route handler
 * (D-049), never the API. Anything other than a well-formed success body is an error.
 */
export async function fetchCompanySearch(
  orgId: string,
  q: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<CompanyOption[]> {
  let res: Response;
  try {
    res = await fetchImpl(companySearchPath(orgId, q), {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (cause) {
    // An aborted request is not a failure; let the query layer see it as such.
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new CompanySearchError("The search could not reach the server.", { cause });
  }
  if (!res.ok) throw new CompanySearchError(`The search failed (${String(res.status)}).`);
  const parsed = companySearchResponseSchema.safeParse(await res.json().catch(() => undefined));
  if (!parsed.success) throw new CompanySearchError("The search returned an unexpected answer.");
  return parsed.data.items;
}
