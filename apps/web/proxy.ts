import type { NextRequest } from "next/server";
import { redirectWithCookies, updateSession } from "@/lib/supabase/proxy";

/**
 * Refreshes the Supabase session on every matched request and does optimistic redirects.
 * This is not the security boundary: protected layouts and Server Actions re-check auth.
 */
export async function proxy(request: NextRequest) {
  const { response, claims } = await updateSession(request);
  const { pathname, search } = request.nextUrl;

  const isProtected =
    pathname === "/app" ||
    pathname.startsWith("/app/") ||
    pathname === "/onboarding" ||
    pathname.startsWith("/onboarding/") ||
    pathname === "/invite";
  const isAuthPage = pathname === "/sign-in" || pathname === "/sign-up";

  // Route handlers under /app/api answer programmatic callers: a status, not a sign-in page.
  if (!claims && pathname.startsWith("/app/api/")) {
    return Response.json(
      { error: { code: "AUTH_REQUIRED" } },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  if (!claims && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return redirectWithCookies(response, url);
  }

  if (claims && isAuthPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/app";
    url.search = "";
    return redirectWithCookies(response, url);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
