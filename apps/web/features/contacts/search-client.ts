import { contactSearchPath, contactSearchResponseSchema } from "./search";
import type { ContactOption } from "./search";

/** A failed contact search; carries nothing from the server beyond a short code. */
export class ContactSearchError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ContactSearchError";
  }
}

/**
 * Browser-side query function of the contact combobox. It calls our own read-only route handler
 * (D-049), never the API. Anything other than a well-formed success body is an error.
 */
export async function fetchContactSearch(
  orgId: string,
  q: string,
  companyId: string | undefined,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ContactOption[]> {
  let res: Response;
  try {
    res = await fetchImpl(contactSearchPath(orgId, q, companyId), {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (cause) {
    // An aborted request is not a failure; let the query layer see it as such.
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new ContactSearchError("The search could not reach the server.", { cause });
  }
  if (!res.ok) throw new ContactSearchError(`The search failed (${String(res.status)}).`);
  const parsed = contactSearchResponseSchema.safeParse(await res.json().catch(() => undefined));
  if (!parsed.success) throw new ContactSearchError("The search returned an unexpected answer.");
  return parsed.data.items;
}
