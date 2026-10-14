import { expect, test } from "@playwright/test";
import { createOrganization, password, signUp, uniqueEmail, uniqueSuffix } from "./helpers";

const email = uniqueEmail();

test.describe.configure({ mode: "serial" });

test("unauthenticated /app redirects to sign-in with next", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp$/);
});

test("sign up, sign out, protected again, sign in, redirect away from auth pages", async ({
  page,
}) => {
  await signUp(page, email);
  await createOrganization(page, "Auth Co", `auth-${uniqueSuffix()}`);
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText(email)).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.goto("/app");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp$/);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app$/);

  await page.goto("/sign-in");
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/sign-up");
  await expect(page).toHaveURL(/\/app$/);
});

test("wrong password shows a generic error", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("wrong-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Invalid email or password" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("validation errors are shown and linked to inputs", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByRole("button", { name: "Create account" }).click();
  const name = page.getByLabel("Name");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toBeFocused();
  await expect(page.getByText("Enter your name")).toBeVisible();
});
