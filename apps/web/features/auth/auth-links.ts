import { safeNext } from "./safe-next";

/**
 * Link between the sign-in and sign-up pages that keeps a valid `next` target, so an invitee who
 * has to create an account still lands back on their invitation.
 */
export function authLinkHref(path: "/sign-in" | "/sign-up", next: string | undefined): string {
  const target = safeNext(next);
  return target === null ? path : `${path}?next=${encodeURIComponent(target)}`;
}
