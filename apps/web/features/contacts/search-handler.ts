import { ApiError } from "@/lib/api/errors";
import { CONTACT_SEARCH_LIMIT, contactSearchParamsSchema } from "./search";
import type { ContactOption } from "./search";

/** The slice of the API's contact page this handler needs; injected so it is testable. */
export type FetchContactNames = (
  orgId: string,
  query: { q: string; companyId: string | undefined },
  limit: number,
) => Promise<{
  items: {
    id: string;
    fullName: string;
    email: string | null;
    company: { name: string } | null;
  }[];
}>;

const HEADERS = { "Cache-Control": "private, no-store" } as const;

function failure(status: number, code: string, requestId?: string): Response {
  return Response.json(
    { error: { code, ...(requestId === undefined ? {} : { requestId }) } },
    { status, headers: HEADERS },
  );
}

/**
 * Read-only BFF handler for the contact combobox (D-049). Input is validated with Zod, the answer
 * carries only `{ id, fullName, email, companyName }`, and a failed API call becomes
 * `{ error: { code, requestId } }` with the same status. The raw API body and any stack never
 * reach the browser.
 */
export async function handleContactSearch(
  input: { orgId: string; q: string | null; companyId: string | null },
  fetchContacts: FetchContactNames,
): Promise<Response> {
  const parsed = contactSearchParamsSchema.safeParse({
    orgId: input.orgId,
    q: input.q ?? "",
    companyId: input.companyId ?? undefined,
  });
  if (!parsed.success) return failure(400, "VALIDATION_FAILED");

  let page: Awaited<ReturnType<FetchContactNames>>;
  try {
    page = await fetchContacts(
      parsed.data.orgId,
      { q: parsed.data.q, companyId: parsed.data.companyId },
      CONTACT_SEARCH_LIMIT,
    );
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // Status 0 is "no response at all"; a 2xx here means the API sent a body we could not read.
    const status = error.status >= 400 && error.status <= 599 ? error.status : 502;
    return failure(status, error.code, error.requestId);
  }

  const items: ContactOption[] = page.items.slice(0, CONTACT_SEARCH_LIMIT).map((contact) => ({
    id: contact.id,
    fullName: contact.fullName,
    email: contact.email,
    companyName: contact.company?.name ?? null,
  }));
  return Response.json({ items }, { headers: HEADERS });
}
