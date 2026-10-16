import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * TEST ONLY (D-033, D-041). This module hands out the local Supabase service-role key, which
 * bypasses RLS. It refuses to run when NODE_ENV is "production", never logs values, and must never
 * be imported by application code (apps/web, apps/api and apps/worker runtime sources).
 */

export interface LocalSupabase {
  url: string;
  publishableKey: string;
  serviceRoleKey: string;
}

export interface LocalSupabaseOptions {
  /** Environment to read from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** Returns the flat object printed by `supabase status -o json`. Defaults to running the CLI. */
  readStatus?: () => Record<string, string | undefined>;
}

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

function readStatusFromCli(): Record<string, string | undefined> {
  // stdout is a flat JSON object; stderr only carries CLI notices and is dropped, so nothing from
  // the status output can reach a log.
  const stdout = execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(stdout) as Record<string, string | undefined>;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

/** Throws if called in a production process. Exported for tests. */
export function assertNotProduction(env: Record<string, string | undefined> = process.env): void {
  if (env["NODE_ENV"] === "production") {
    throw new Error("@atlas/testing is test-only and must not run with NODE_ENV=production.");
  }
}

let cached: LocalSupabase | undefined;

/**
 * Resolves the local stack's URL and keys. Environment variables (`SUPABASE_URL`,
 * `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) win; any that are unset come from
 * `supabase status -o json`. The default call is cached; passing options bypasses the cache.
 */
export function getLocalSupabase(options: LocalSupabaseOptions = {}): LocalSupabase {
  const env = options.env ?? process.env;
  assertNotProduction(env);
  const useCache = options.env === undefined && options.readStatus === undefined;
  if (useCache && cached !== undefined) return cached;

  let url = nonEmpty(env["SUPABASE_URL"]);
  let publishableKey = nonEmpty(env["SUPABASE_PUBLISHABLE_KEY"]);
  let serviceRoleKey = nonEmpty(env["SUPABASE_SERVICE_ROLE_KEY"]);

  if (url === undefined || publishableKey === undefined || serviceRoleKey === undefined) {
    let status: Record<string, string | undefined>;
    try {
      status = (options.readStatus ?? readStatusFromCli)();
    } catch {
      throw new Error(
        "Could not read `supabase status`. Is local Supabase running (pnpm infra:start)?",
      );
    }
    url ??= nonEmpty(status["API_URL"]);
    publishableKey ??= nonEmpty(status["PUBLISHABLE_KEY"]);
    serviceRoleKey ??= nonEmpty(status["SERVICE_ROLE_KEY"]);
  }
  if (url === undefined || publishableKey === undefined || serviceRoleKey === undefined) {
    throw new Error(
      "Local Supabase did not provide API_URL, PUBLISHABLE_KEY and SERVICE_ROLE_KEY. Is it running?",
    );
  }
  const resolved = { url, publishableKey, serviceRoleKey };
  if (useCache) cached = resolved;
  return resolved;
}

/** Clears the cached stack info. For tests of this package. */
export function resetLocalSupabaseCache(): void {
  cached = undefined;
}
