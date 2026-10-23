import { dealSearchPath, dealSearchResponseSchema } from "./search";
import type { DealOption } from "./search";

/** A failed deal search; carries nothing from the server beyond a short code. */
export class DealSearchError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DealSearchError";
  }
}

/**
 * Browser-side query function of the deal combobox. It calls our own read-only route handler
 * (D-049), never the API. Anything other than a well-formed success body is an error.
 */
export async function fetchDealSearch(
  orgId: string,
  q: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<DealOption[]> {
  let res: Response;
  try {
    res = await fetchImpl(dealSearchPath(orgId, q), {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (cause) {
    // An aborted request is not a failure; let the query layer see it as such.
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new DealSearchError("The search could not reach the server.", { cause });
  }
  if (!res.ok) throw new DealSearchError(`The search failed (${String(res.status)}).`);
  const parsed = dealSearchResponseSchema.safeParse(await res.json().catch(() => undefined));
  if (!parsed.success) throw new DealSearchError("The search returned an unexpected answer.");
  return parsed.data.items;
}
