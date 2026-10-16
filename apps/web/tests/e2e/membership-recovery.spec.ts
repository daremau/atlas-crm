import {
  adminAddMember,
  adminRemoveMember,
  cleanupTestUsers,
  createTestOrg,
  createTestUser,
} from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { uniqueSuffix } from "./helpers";

// CRM-014 leftover: when the remembered organization's membership vanishes mid-session, the next
// `/app` load must recover (another organization, or onboarding) instead of looping on an error.
test.afterAll(async () => {
  await cleanupTestUsers();
});

async function signInAs(page: Page, user: TestUser): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

async function rememberOrganization(page: Page, orgId: string): Promise<void> {
  const baseURL = new URL(page.url()).origin;
  await page.context().addCookies([{ name: "atlas_org", value: orgId, url: baseURL }]);
}

test("removed from the remembered organization: lands on another one without an error loop", async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const user = await createTestUser({ displayName: "Recovery User" });
  const other = await createTestUser({ displayName: "Other Owner" });
  const gone = await createTestOrg(user, { name: `Gone ${suffix}` });
  const stay = await createTestOrg(other, { name: `Stay ${suffix}` });
  await adminAddMember(stay.id, user.id, "MANAGER");

  await signInAs(page, user);
  await rememberOrganization(page, gone.id);
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: `${gone.name} · Owner` })).toBeVisible();

  await adminRemoveMember(gone.id, user.id);
  await page.goto("/app");

  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: `${stay.name} · Manager` })).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
});

test("removed from their only organization: lands on onboarding", async ({ page }) => {
  const user = await createTestUser({ displayName: "Lonely User" });
  const only = await createTestOrg(user, { name: `Only ${uniqueSuffix()}` });

  await signInAs(page, user);
  await rememberOrganization(page, only.id);
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: `${only.name} · Owner` })).toBeVisible();

  await adminRemoveMember(only.id, user.id);
  await page.goto("/app");

  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { name: "Create your organization" })).toBeVisible();
});
