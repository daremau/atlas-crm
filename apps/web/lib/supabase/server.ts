import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/env";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers. Uses the publishable
 * key only; it is for auth and session handling, not for CRM data (the API owns that).
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(env.supabase.url, env.supabase.publishableKey, {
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
