import { problemDetailsSchema } from "@atlas/contracts";
import type { ErrorCode } from "@atlas/contracts";

/** `NETWORK_ERROR` means the request never produced an HTTP response (API down, DNS, timeout). */
export type ApiErrorCode = ErrorCode | "NETWORK_ERROR";

export interface ApiFieldError {
  path: string;
  message: string;
}

/** A failed API call, parsed from Problem Details when the API produced one. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly detail: string | undefined;
  readonly requestId: string | undefined;
  readonly errors: ApiFieldError[];

  constructor(init: {
    status: number;
    code: ApiErrorCode;
    detail?: string | undefined;
    requestId?: string | undefined;
    errors?: ApiFieldError[] | undefined;
    cause?: unknown;
  }) {
    super(init.detail ?? init.code, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.detail = init.detail;
    this.requestId = init.requestId;
    this.errors = init.errors ?? [];
  }
}

/**
 * Builds an `ApiError` from a failed response. A body that is not valid Problem Details (for
 * example an HTML error page from a proxy) still yields an `ApiError`, using the status and the
 * `X-Request-ID` header, so callers only ever deal with one error type.
 */
export async function parseApiError(res: Response): Promise<ApiError> {
  const headerRequestId = res.headers.get("x-request-id") ?? undefined;
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  const parsed = problemDetailsSchema.safeParse(body);
  if (parsed.success) {
    return new ApiError({
      status: parsed.data.status,
      code: parsed.data.code,
      detail: parsed.data.detail,
      requestId: parsed.data.requestId,
      errors: parsed.data.errors,
    });
  }
  return new ApiError({
    status: res.status,
    code: "INTERNAL_ERROR",
    detail: "The server returned an unexpected response.",
    requestId: headerRequestId,
  });
}
