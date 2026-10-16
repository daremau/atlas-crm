import {
  adminAddMember,
  adminCreateUser,
  adminFindOrganizationId,
  trackTestUser,
} from "@atlas/testing";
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
  const email = uniqueEmail();
  const created = await adminCreateUser({ email, password, displayName });
  trackTestUser(created.id);
  await adminAddMember(await adminFindOrganizationId(orgSlug), created.id, role);
  return { id: created.id, email, password };
}

/** Signs in through the UI; lands on /app. */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

export { adminExpireInvitation as expireInvitation } from "@atlas/testing";
