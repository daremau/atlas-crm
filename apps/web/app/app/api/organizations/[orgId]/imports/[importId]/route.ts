import { z } from "zod";
import { getImport } from "@/features/imports/api";
import { ApiError } from "@/lib/api/errors";

const paramsSchema = z.object({ orgId: z.uuid(), importId: z.uuid() });
const HEADERS = { "Cache-Control": "private, no-store" } as const;

function failure(status: number, code: string, requestId?: string): Response {
  return Response.json(
    { error: { code, ...(requestId === undefined ? {} : { requestId }) } },
    { status, headers: HEADERS },
  );
}

/**
 * Read-only BFF route for live import progress (D-049). The session cookie is already checked by
 * the `/app` proxy; the API re-checks the caller's token and membership on the real call. GET
 * only: mutations (upload, reject download) are Server Actions.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orgId: string; importId: string }> },
): Promise<Response> {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) return failure(400, "VALIDATION_FAILED");

  try {
    const job = await getImport(parsed.data.orgId, parsed.data.importId);
    return Response.json(job, { headers: HEADERS });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const status = error.status >= 400 && error.status <= 599 ? error.status : 502;
    return failure(status, error.code, error.requestId);
  }
}
