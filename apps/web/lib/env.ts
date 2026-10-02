import { loadWebConfig } from "@atlas/config/web";

/**
 * Validated public configuration, checked once when this module is first loaded, so a missing
 * variable fails `next build` and `next dev` instead of surfacing later at runtime.
 *
 * Next.js only inlines `NEXT_PUBLIC_*` variables that the code references literally, so each one
 * is read as `process.env.NEXT_PUBLIC_X` below. Never pass `process.env` itself (or index it with
 * a variable): the values would be missing in the browser bundle. Only public values belong here;
 * server secrets must never be added to the web app.
 */
export const env = loadWebConfig({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
});
