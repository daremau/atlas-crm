import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkerConfig } from "@atlas/config";
import type { Database } from "@atlas/database-types";

/**
 * The worker's service-role client (D-009: the worker is a documented service-role user).
 * Service role bypasses RLS, so every statement built on it must carry an explicit
 * `organization_id` from a trusted, system-written source — the delivery repository below
 * takes it from the envelope, which the dispatcher built from the outbox row.
 */
export function createServiceRoleClient(config: WorkerConfig): SupabaseClient<Database> {
  return createClient<Database>(config.supabase.url, config.supabase.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
