import type { NextRequest } from "next/server";
import { listDeals } from "@/features/deals/api";
import { DEFAULT_PARAMS } from "@/features/deals/list-params";
import { handleDealSearch } from "@/features/deals/search-handler";

/**
 * Read-only deal search for the deal combobox (D-049). GET only: mutations are Server Actions.
 * The `/app` proxy rule already requires a session; the API re-checks it with the caller's
 * token on every call.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgId: string }> },
): Promise<Response> {
  const { orgId } = await params;
  return handleDealSearch({ orgId, q: request.nextUrl.searchParams.get("q") }, searchDeals);
}

async function searchDeals(orgId: string, q: string, limit: number) {
  const page = await listDeals(
    orgId,
    {
      ...DEFAULT_PARAMS,
      q: q === "" ? undefined : q,
      sort: "name",
      dir: "asc",
    },
    "",
    limit,
  );
  return page;
}
