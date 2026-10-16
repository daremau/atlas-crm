import type { NextRequest } from "next/server";
import { searchCompanies } from "@/features/companies/api";
import { handleCompanySearch } from "@/features/companies/search-handler";

/**
 * Read-only company search for the company combobox (D-049). GET only: mutations are Server
 * Actions. The `/app` proxy rule already requires a session; the API re-checks it with the
 * caller's token on every call.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgId: string }> },
): Promise<Response> {
  const { orgId } = await params;
  return handleCompanySearch({ orgId, q: request.nextUrl.searchParams.get("q") }, searchCompanies);
}
