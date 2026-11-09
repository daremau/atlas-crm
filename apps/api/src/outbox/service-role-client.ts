import { Inject, Injectable } from "@nestjs/common";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApiConfig } from "@atlas/config";
import type { Database } from "@atlas/database-types";
import { API_CONFIG } from "../config/config.tokens.js";

/**
 * The service-role Supabase client, confined to the outbox module (D-009: the dispatcher is the
 * first and only API service-role use). Service role bypasses RLS, so every use must be
 * justifiable without it: the dispatcher only touches `outbox_events` rows the system itself
 * wrote (never user input), claims them with `FOR UPDATE SKIP LOCKED`, and handles each event
 * under its row's `organization_id`.
 */
@Injectable()
export class OutboxServiceRoleClient {
  private readonly client: SupabaseClient<Database>;

  constructor(@Inject(API_CONFIG) config: ApiConfig) {
    this.client = createClient<Database>(config.supabase.url, config.supabase.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }

  get(): SupabaseClient<Database> {
    return this.client;
  }
}
