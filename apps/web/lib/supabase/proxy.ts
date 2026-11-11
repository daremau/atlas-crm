import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";

/**
 * Refreshes the Supabase session for a request and returns the response that carries the
 * refreshed cookies, plus the verified JWT claims (null when signed out).
 *
 * Do not run code between creating the client and `getClaims()`: it validates the JWT and
 * refreshes it through the Auth server when expired. Never rely on `getSession()` on the server.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.supabase.url, env.supabase.publishableKey, {
    // Hardened flags, matching lib/supabase/server.ts (CRM-060, D-101).
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  const { data } = await supabase.auth.getClaims();

  return { response, claims: data?.claims ?? null };
}

/** Redirects while preserving the refreshed session cookies and cache headers of `from`. */
export function redirectWithCookies(from: NextResponse, url: URL) {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  from.headers.forEach((value, key) => {
    if (
      key.toLowerCase().startsWith("cache-control") ||
      key.toLowerCase() === "expires" ||
      key.toLowerCase() === "pragma"
    ) {
      redirect.headers.set(key, value);
    }
  });
  return redirect;
}
