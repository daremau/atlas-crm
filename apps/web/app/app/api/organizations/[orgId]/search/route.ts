import type { NextRequest } from "next/server";
import { searchGlobal } from "@/features/search/api";
import { handleGlobalSearch } from "@/features/search/search-handler";

/**
 * Read-only global search for the command palette (D-049). GET only: mutations are Server
 * Actions. The `/app` proxy rule already requires a session; the API re-checks it with the
 * caller's token on every call.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgId: string }> },
): Promise<Response> {
  const { orgId } = await params;
  return handleGlobalSearch({ orgId, q: request.nextUrl.searchParams.get("q") }, searchGlobal);
}
