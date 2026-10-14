import { Inject, Injectable } from "@nestjs/common";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApiConfig } from "@atlas/config";
import type { Database } from "@atlas/database-types";
import { API_CONFIG } from "../config/config.tokens.js";
import type { RequestUser } from "../auth/request-user.js";

export type UserSupabaseClient = SupabaseClient<Database>;

/**
 * Builds Supabase clients that act as the caller (publishable key + the caller's JWT), so RLS
 * applies. The API has no service-role client (D-009).
 */
@Injectable()
export class SupabaseClientFactory {
  constructor(@Inject(API_CONFIG) private readonly config: ApiConfig) {}

  forUser(user: RequestUser): UserSupabaseClient {
    return createClient<Database>(this.config.supabase.url, this.config.supabase.publishableKey, {
      global: { headers: { Authorization: `Bearer ${user.accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
}
