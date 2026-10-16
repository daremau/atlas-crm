import type { NextRequest } from "next/server";
import { searchContacts } from "@/features/contacts/api";
import { handleContactSearch } from "@/features/contacts/search-handler";

/**
 * Read-only contact search for the contact combobox (D-049). GET only: mutations are Server
 * Actions. The `/app` proxy rule already requires a session; the API re-checks it with the
 * caller's token on every call.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgId: string }> },
): Promise<Response> {
  const { orgId } = await params;
  const search = request.nextUrl.searchParams;
  return handleContactSearch(
    { orgId, q: search.get("q"), companyId: search.get("companyId") },
    searchContacts,
  );
}
