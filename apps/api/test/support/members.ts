import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";
import type { Role } from "@atlas/contracts";

/**
 * TEST SUPPORT ONLY (D-033). Tests seed memberships (a shortcut around invitations) and age
 * invitations with a service-role client. The key is read from `supabase status -o json` at test
 * time: it is never in app config, env files or logs. CRM-015 moves this into `packages/testing`.
 */
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

let cached: SupabaseClient<Database> | undefined;

function serviceClient(): SupabaseClient<Database> {
  if (cached !== undefined) return cached;
  const stdout = execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const status = JSON.parse(stdout) as Record<string, string | undefined>;
  const url = status["API_URL"];
  const key = status["SERVICE_ROLE_KEY"];
  if (url === undefined || key === undefined) {
    throw new Error("`supabase status` did not report API_URL / SERVICE_ROLE_KEY. Is Supabase up?");
  }
  cached = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cached;
}

/** Adds `userId` to `orgId` with `role`, bypassing RLS. Test setup only. */
export async function addMember(orgId: string, userId: string, role: Role): Promise<void> {
  const { error } = await serviceClient()
    .from("organization_members")
    .insert({ organization_id: orgId, user_id: userId, role });
  if (error) throw new Error(`addMember failed: ${error.message}`);
}

/** Counts members with `role` in `orgId`, bypassing RLS. Test assertions only. */
export async function countMembersWithRole(orgId: string, role: Role): Promise<number> {
  const { count, error } = await serviceClient()
    .from("organization_members")
    .select("user_id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("role", role);
  if (error) throw new Error(`countMembersWithRole failed: ${error.message}`);
  return count ?? 0;
}

/** Moves a pending invitation's expiry into the past, bypassing RLS. Test setup only. */
export async function expireInvitation(orgId: string, email: string): Promise<void> {
  const { error } = await serviceClient()
    .from("organization_invitations")
    .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
    .eq("organization_id", orgId)
    .eq("email", email.toLowerCase());
  if (error) throw new Error(`expireInvitation failed: ${error.message}`);
}
