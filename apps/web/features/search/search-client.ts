import { globalSearchResponseSchema } from "@atlas/contracts";
import type { GlobalSearchResponse } from "@atlas/contracts";
import { globalSearchPath } from "./search";

/** A failed global search; carries nothing from the server beyond a short code. */
export class GlobalSearchError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "GlobalSearchError";
  }
}

/**
 * Browser-side query function of the command palette. It calls our own read-only route handler
 * (D-049), never the API. Anything other than a well-formed success body is an error.
 */
export async function fetchGlobalSearch(
  orgId: string,
  q: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<GlobalSearchResponse> {
  let res: Response;
  try {
    res = await fetchImpl(globalSearchPath(orgId, q), {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (cause) {
    // An aborted request is not a failure; let the query layer see it as such.
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new GlobalSearchError("The search could not reach the server.", { cause });
  }
  if (!res.ok) throw new GlobalSearchError(`The search failed (${String(res.status)}).`);
  const parsed = globalSearchResponseSchema.safeParse(await res.json().catch(() => undefined));
  if (!parsed.success) throw new GlobalSearchError("The search returned an unexpected answer.");
  return parsed.data;
}
