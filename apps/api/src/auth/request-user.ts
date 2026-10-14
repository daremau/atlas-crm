export interface RequestUser {
  readonly id: string;
  readonly email: string;
  /** Raw access token, forwarded to Supabase so RLS applies as the caller. Non-enumerable. */
  readonly accessToken: string;
}

/** Builds a `RequestUser` whose token cannot be serialized into a log line by accident. */
export function createRequestUser(id: string, email: string, accessToken: string): RequestUser {
  const user = { id, email } as { id: string; email: string; accessToken: string };
  Object.defineProperty(user, "accessToken", {
    value: accessToken,
    enumerable: false,
    writable: false,
  });
  return user;
}
