import "server-only";
import type { z } from "zod";
import { env } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { ApiError } from "./errors";
import { requestApi, requestApiForm, requestApiNoContent } from "./request";
import type { ApiMethod } from "./request";

export interface ApiFetchOptions<S extends z.ZodType> {
  method?: ApiMethod;
  body?: unknown;
  schema: S;
}

async function sessionToken(): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (accessToken === undefined) {
    throw new ApiError({ status: 401, code: "AUTH_REQUIRED", detail: "Not signed in." });
  }
  return accessToken;
}

/**
 * Server-side client for the Atlas API. The browser never calls the API or Supabase for CRM data
 * (AGENTS.md section 3); Server Components and Server Actions call it with the session's token.
 *
 * Reading the access token from the session is fine here: the API verifies the token's signature
 * and expiry on every request, so the web app never has to trust it. The proxy has already
 * refreshed the session cookie via `getClaims()`.
 */
export async function apiFetch<S extends z.ZodType>(
  path: string,
  options: ApiFetchOptions<S>,
): Promise<z.output<S>> {
  const accessToken = await sessionToken();
  return requestApi({
    baseUrl: env.apiUrl,
    accessToken,
    path,
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(options.body === undefined ? {} : { body: options.body }),
    schema: options.schema,
  });
}

/** Multipart upload (CSV import): the session token is added server-side, never in the browser. */
export async function apiFetchForm<S extends z.ZodType>(
  path: string,
  formData: FormData,
  schema: S,
): Promise<z.output<S>> {
  return requestApiForm({
    baseUrl: env.apiUrl,
    accessToken: await sessionToken(),
    path,
    formData,
    schema,
  });
}

/** Server-side call to an endpoint that answers `204 No Content`. */
export async function apiFetchNoContent(
  path: string,
  options: { method: ApiMethod; body?: unknown },
): Promise<void> {
  await requestApiNoContent({
    baseUrl: env.apiUrl,
    accessToken: await sessionToken(),
    path,
    method: options.method,
    ...(options.body === undefined ? {} : { body: options.body }),
  });
}
