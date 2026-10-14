import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { ApiConfig } from "@atlas/config";

export interface TestUser {
  id: string;
  email: string;
  displayName: string;
  accessToken: string;
}

/** Signs up a brand-new user with random credentials through real local Supabase Auth. */
export async function signUpUser(config: ApiConfig, displayName: string): Promise<TestUser> {
  const client = createClient(config.supabase.url, config.supabase.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const email = `int-${randomUUID()}@example.com`;
  const { data, error } = await client.auth.signUp({
    email,
    password: `pw-${randomUUID()}`,
    options: { data: { display_name: displayName } },
  });
  if (error || !data.session || !data.user) {
    throw new Error(`sign-up failed: ${error?.message ?? "no session (email confirmation on?)"}`);
  }
  return { id: data.user.id, email, displayName, accessToken: data.session.access_token };
}
