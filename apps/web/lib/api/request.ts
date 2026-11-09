import type { z } from "zod";
import { ApiError, parseApiError } from "./errors";

export type ApiMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface ApiCall {
  baseUrl: string;
  accessToken: string;
  path: string;
  method?: ApiMethod;
  body?: unknown;
  /** Injectable for tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
}

export interface ApiRequest<S extends z.ZodType> extends ApiCall {
  /** Contract schema the success body is parsed with. */
  schema: S;
}

export interface ApiFormRequest<S extends z.ZodType> {
  baseUrl: string;
  accessToken: string;
  path: string;
  formData: FormData;
  /** Contract schema the success body is parsed with. */
  schema: S;
  fetchImpl?: typeof fetch;
}

/** `req_<32 hex>`: the same shape the API generates (D-023). */
function newRequestId(): string {
  return `req_${crypto.randomUUID().replaceAll("-", "")}`;
}

/** Sends the request; every failure (network, non-2xx) is thrown as an `ApiError`. */
async function send(options: ApiCall): Promise<{ res: Response; requestId: string }> {
  const { baseUrl, accessToken, path, method = "GET", body } = options;
  const doFetch = options.fetchImpl ?? fetch;
  const requestId = newRequestId();

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
    "X-Request-ID": requestId,
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await doFetch(new URL(path, baseUrl), {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
    });
  } catch (cause) {
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      detail: "Could not reach the server.",
      requestId,
      cause,
    });
  }

  if (!res.ok) throw await parseApiError(res);
  return { res, requestId };
}

async function decode<S extends z.ZodType>(
  res: Response,
  schema: S,
  requestId: string,
): Promise<z.output<S>> {
  const parsed = schema.safeParse(await res.json().catch(() => undefined));
  if (!parsed.success) {
    throw new ApiError({
      status: res.status,
      code: "INTERNAL_ERROR",
      detail: "The server returned an unexpected response.",
      requestId: res.headers.get("x-request-id") ?? requestId,
      cause: parsed.error,
    });
  }
  return parsed.data;
}

/**
 * Calls the Atlas API with a Bearer token and returns the body parsed with a contract schema.
 * Every failure is an `ApiError`: Problem Details responses, non-JSON error pages, network
 * failures and responses that do not match the contract.
 */
export async function requestApi<S extends z.ZodType>(
  options: ApiRequest<S>,
): Promise<z.output<S>> {
  const { res, requestId } = await send(options);
  return decode(res, options.schema, requestId);
}

/**
 * Multipart variant for the CSV upload (CRM-047). The browser sets the boundary, so no
 * `Content-Type` header is written here; errors follow the same Problem Details path.
 */
export async function requestApiForm<S extends z.ZodType>(
  options: ApiFormRequest<S>,
): Promise<z.output<S>> {
  const { baseUrl, accessToken, path, formData, schema } = options;
  const doFetch = options.fetchImpl ?? fetch;
  const requestId = newRequestId();
  let res: Response;
  try {
    res = await doFetch(new URL(path, baseUrl), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        "X-Request-ID": requestId,
      },
      body: formData,
      cache: "no-store",
    });
  } catch (cause) {
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      detail: "Could not reach the server.",
      requestId,
      cause,
    });
  }
  if (!res.ok) throw await parseApiError(res);
  return decode(res, schema, requestId);
}

/** Like `requestApi` for endpoints that answer `204 No Content` (for example DELETE). */
export async function requestApiNoContent(options: ApiCall): Promise<void> {
  await send(options);
}
