import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/env";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers. Uses the publishable
 * key only; it is for auth and session handling, not for CRM data (the API owns that).
 *
 * Cookie flags (CRM-060, D-101): the library default leaves session cookies JavaScript-readable
 * (`httpOnly: false`, no `secure`). No client code reads `document.cookie` or web storage — the
 * server reads the Cookie header and the browser sends httpOnly cookies automatically — so the
 * flags are hardened here: httpOnly always, Secure in production, SameSite Lax.
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(env.supabase.url, env.supabase.publishableKey, {
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies and Next.js throws here. That is expected: the
          // proxy refreshes the session and writes the cookies, so ignoring it is safe.
        }
      },
    },
  });
}
