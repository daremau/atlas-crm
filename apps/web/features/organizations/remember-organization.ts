import "server-only";
import { cookies } from "next/headers";
import { ORG_COOKIE } from "./current-organization";

/** Remembers the current organization in a cookie. UX only: it grants nothing (D-028). */
export async function rememberOrganization(orgId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ORG_COOKIE, orgId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}
