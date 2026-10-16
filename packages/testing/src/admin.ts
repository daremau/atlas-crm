import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";
import type { Role } from "@atlas/contracts";
import { getLocalSupabase } from "./local-supabase.js";

/**
 * SERVICE-ROLE HELPERS. Everything here BYPASSES RLS and exists for test setup and for asserting
 * state behind a user's back (D-033, D-041). Never use these to exercise isolation: use the
 * `client` of a `TestUser` for that.
 */

let cached: SupabaseClient<Database> | undefined;

/** Service-role client (bypasses RLS). Test setup and out-of-band assertions only. */
export function getAdminClient(): SupabaseClient<Database> {
  if (cached !== undefined) return cached;
  const { url, serviceRoleKey } = getLocalSupabase();
  cached = createClient<Database>(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cached;
}

/** Adds `userId` to `orgId` with `role`, bypassing RLS. */
export async function adminAddMember(orgId: string, userId: string, role: Role): Promise<void> {
  const { error } = await getAdminClient()
    .from("organization_members")
    .insert({ organization_id: orgId, user_id: userId, role });
  if (error) throw new Error(`adminAddMember failed: ${error.message}`);
}

/** Removes `userId` from `orgId`, bypassing RLS and the last-owner rule. */
export async function adminRemoveMember(orgId: string, userId: string): Promise<void> {
  const { error } = await getAdminClient()
    .from("organization_members")
    .delete()
    .eq("organization_id", orgId)
    .eq("user_id", userId);
  if (error) throw new Error(`adminRemoveMember failed: ${error.message}`);
}

/** Counts members with `role` in `orgId`, bypassing RLS. */
export async function adminCountMembersWithRole(orgId: string, role: Role): Promise<number> {
  const { count, error } = await getAdminClient()
    .from("organization_members")
    .select("user_id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("role", role);
  if (error) throw new Error(`adminCountMembersWithRole failed: ${error.message}`);
  return count ?? 0;
}

/** Counts rows of `table` visible to the service role, optionally for one organization. */
export async function adminCountRows(
  table: "organizations" | "organization_members" | "organization_invitations" | "profiles",
  filter?: { column: string; value: string },
): Promise<number> {
  let query = getAdminClient().from(table).select("*", { count: "exact", head: true });
  if (filter !== undefined) query = query.eq(filter.column, filter.value);
  const { count, error } = await query;
  if (error) throw new Error(`adminCountRows failed: ${error.message}`);
  return count ?? 0;
}

/** Moves pending invitations for `email` (optionally in one org) into the past, bypassing RLS. */
export async function adminExpireInvitation(email: string, orgId?: string): Promise<void> {
  let query = getAdminClient()
    .from("organization_invitations")
    .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
    .eq("email", email.toLowerCase());
  if (orgId !== undefined) query = query.eq("organization_id", orgId);
  const { error } = await query;
  if (error) throw new Error(`adminExpireInvitation failed: ${error.message}`);
}

/** Looks up an organization id by slug, bypassing RLS. */
export async function adminFindOrganizationId(slug: string): Promise<string> {
  const { data, error } = await getAdminClient()
    .from("organizations")
    .select("id")
    .eq("slug", slug)
    .single();
  if (error) throw new Error(`adminFindOrganizationId failed: ${error.message}`);
  return data.id;
}

/** Creates a confirmed auth user (and, via the trigger, a profile) with the Admin API. */
export async function adminCreateUser(options: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{ id: string }> {
  const { data, error } = await getAdminClient().auth.admin.createUser({
    email: options.email,
    password: options.password,
    email_confirm: true,
    user_metadata: { display_name: options.displayName },
  });
  if (error) throw new Error(`adminCreateUser failed: ${error.message}`);
  return { id: data.user.id };
}
