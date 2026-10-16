import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ORG_COOKIE } from "@/features/organizations/current-organization";

/**
 * Clears the remembered organization (UX only, D-028) and returns to `/app`, where the current
 * organization is resolved again. Used when the caller's membership vanished mid-session.
 */
export async function GET(request: Request) {
  const cookieStore = await cookies();
  cookieStore.delete(ORG_COOKIE);
  return NextResponse.redirect(new URL("/app", request.url));
}
