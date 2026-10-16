import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";
import { getAdminClient } from "./admin.js";
import { getLocalSupabase } from "./local-supabase.js";

export type UserClient = SupabaseClient<Database>;

export interface TestUser {
  id: string;
  email: string;
  password: string;
  displayName: string;
  accessToken: string;
  /** Publishable-key client carrying this user's JWT: exactly the production RLS path. */
  client: UserClient;
}

export interface TestOrg {
  id: string;
  name: string;
  slug: string;
}

const createdUserIds = new Set<string>();
const createdOrgIds = new Set<string>();

/** A publishable-key client with no session: what an unauthenticated visitor holds. */
export function createAnonClient(): UserClient {
  const { url, publishableKey } = getLocalSupabase();
  return createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** A publishable-key client that sends `accessToken` as the caller's JWT. */
export function createClientForToken(accessToken: string): UserClient {
  const { url, publishableKey } = getLocalSupabase();
  return createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/**
 * Signs up a brand-new user with a random email through real local Supabase Auth (so the
 * profile trigger runs). The user is remembered for `cleanupTestUsers`.
 */
export async function createTestUser(options: { displayName?: string } = {}): Promise<TestUser> {
  const displayName = options.displayName ?? "Test User";
  const email = `int-${randomUUID()}@example.com`;
  const password = `pw-${randomUUID()}`;
  const { data, error } = await createAnonClient().auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName } },
  });
  if (error || !data.session || !data.user) {
    throw new Error(`sign-up failed: ${error?.message ?? "no session (email confirmation on?)"}`);
  }
  createdUserIds.add(data.user.id);
  const accessToken = data.session.access_token;
  return {
    id: data.user.id,
    email,
    password,
    displayName,
    accessToken,
    client: createClientForToken(accessToken),
  };
}

/** Creates an organization through the `create_organization` RPC, as `user` (so RLS applies). */
export async function createTestOrg(
  user: TestUser,
  options: { name?: string; slug?: string } = {},
): Promise<TestOrg> {
  const name = options.name ?? "Test Org";
  const slug = options.slug ?? `t-${randomUUID().slice(0, 18)}`;
  const { data, error } = await user.client.rpc("create_organization", {
    p_name: name,
    p_slug: slug,
  });
  if (error) throw new Error(`create_organization failed: ${error.message}`);
  createdOrgIds.add(data.id);
  return { id: data.id, name: data.name, slug: data.slug };
}

/** Remembers a user created outside this package (for example through the UI) for cleanup. */
export function trackTestUser(userId: string): void {
  createdUserIds.add(userId);
}

/**
 * Deletes everything created by this process: organizations created by the test users (including
 * ones made through the API, which `created_by` identifies), then the auth users themselves, which
 * cascades to profiles and memberships. Bypasses RLS; call it from `afterAll`.
 */
export async function cleanupTestUsers(): Promise<void> {
  const admin = getAdminClient();
  const userIds = [...createdUserIds];
  const orgIds = [...createdOrgIds];
  createdUserIds.clear();
  createdOrgIds.clear();
  if (orgIds.length > 0) {
    const { error } = await admin.from("organizations").delete().in("id", orgIds);
    if (error) throw new Error(`cleanup of organizations failed: ${error.message}`);
  }
  if (userIds.length > 0) {
    const { error } = await admin.from("organizations").delete().in("created_by", userIds);
    if (error) throw new Error(`cleanup of created organizations failed: ${error.message}`);
  }
  for (const id of userIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw new Error(`cleanup of user failed: ${error.message}`);
  }
}
