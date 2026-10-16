import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

export const password = "correct-horse-battery";

export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function uniqueEmail(): string {
  return `e2e-${uniqueSuffix()}@example.com`;
}

/** Signs up through the UI; a user without organizations lands on /onboarding. */
export async function signUp(page: Page, email: string): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("E2E User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
}

/** Fills and submits the onboarding form; ends on /app showing the new organization. */
export async function createOrganization(page: Page, name: string, slug?: string): Promise<void> {
  await page.getByLabel("Organization name").fill(name);
  if (slug !== undefined) await page.getByLabel("URL name").fill(slug);
  await page.getByRole("button", { name: "Create organization" }).click();
}

/**
 * TEST SUPPORT ONLY (D-033). E2E tests seed users and memberships (a shortcut around invitations)
 * and age invitations with a service-role client whose key is read from `supabase status -o json`
 * at run time. It is never in app config, env files or logs.
 */
let serviceClientCache: SupabaseClient | undefined;

function serviceClient(): SupabaseClient {
  if (serviceClientCache !== undefined) return serviceClientCache;
  const stdout = execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], {
    cwd: resolve(process.cwd(), "../.."),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const status = JSON.parse(stdout) as Record<string, string | undefined>;
  const url = status["API_URL"];
  const key = status["SERVICE_ROLE_KEY"];
  if (url === undefined || key === undefined) throw new Error("Local Supabase is not running.");
  serviceClientCache = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return serviceClientCache;
}

export interface SeededUser {
  id: string;
  email: string;
  password: string;
}

/** Creates a confirmed user and adds them to the organization with this slug. */
export async function seedMember(
  orgSlug: string,
  displayName: string,
  role: "OWNER" | "ADMIN" | "MANAGER" | "SALES_REP",
): Promise<SeededUser> {
  const client = serviceClient();
  const email = uniqueEmail();
  const created = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName },
  });
  if (created.error) throw new Error(`createUser failed: ${created.error.message}`);
  const org = await client.from("organizations").select("id").eq("slug", orgSlug).single();
  if (org.error) throw new Error(`organization lookup failed: ${org.error.message}`);
  const added = await client
    .from("organization_members")
    .insert({ organization_id: org.data.id, user_id: created.data.user.id, role });
  if (added.error) throw new Error(`addMember failed: ${added.error.message}`);
  return { id: created.data.user.id, email, password };
}

/** Signs in through the UI; lands on /app. */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

/** Moves a pending invitation's expiry into the past. Test setup only. */
export async function expireInvitation(email: string): Promise<void> {
  const { error } = await serviceClient()
    .from("organization_invitations")
    .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
    .eq("email", email.toLowerCase());
  if (error) throw new Error(`expireInvitation failed: ${error.message}`);
}
