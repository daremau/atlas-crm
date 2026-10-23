import type { NextRequest } from "next/server";
import { listDeals } from "@/features/deals/api";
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
      q: q === "" ? undefined : q,
      sort: "name",
      dir: "asc",
      pipelineId: undefined,
      stageId: undefined,
      status: "all",
      owner: undefined,
      companyId: undefined,
      contactId: undefined,
      archived: "active",
      cursor: undefined,
    },
    "",
    limit,
  );
  return page;
}
