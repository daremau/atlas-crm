import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createOrganization, signUp, uniqueEmail, uniqueSuffix } from "./helpers";

test.describe.configure({ mode: "serial" });

const suffix = uniqueSuffix();
const first = { name: `First ${suffix}`, slug: `first-${suffix}` };
const second = { name: `Second ${suffix}`, slug: `second-${suffix}` };

async function openSwitcher(page: Page) {
  await page.getByRole("button", { name: "Switch organization" }).click();
}

test("sign-up lands on onboarding; slug follows the name until edited; org is created", async ({
  page,
}) => {
  await signUp(page, uniqueEmail());
  await expect(page.getByRole("heading", { name: "Create your organization" })).toBeVisible();

  await page.getByLabel("Organization name").fill("Café Münster");
  await expect(page.getByLabel("URL name")).toHaveValue("cafe-munster");

  await page.getByLabel("URL name").fill(first.slug);
  await page.getByLabel("Organization name").fill(first.name);
  await expect(page.getByLabel("URL name")).toHaveValue(first.slug);

  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText(`${first.name} · Owner`, { exact: true })).toBeVisible();
});

test("validation errors are shown on the form in plain language", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByLabel("Organization name")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter an organization name")).toBeVisible();
  await page.getByLabel("Organization name").fill("Ok");
  await page.getByLabel("URL name").fill("ab");
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByText("URL name must be 3–48 characters")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Too small");
  await expect(page).toHaveURL(/\/onboarding$/);
});

test("the onboarding form has no serious or critical axe violations", async ({ page }) => {
  const check = async () => {
    const results = await new AxeBuilder({ page }).analyze();
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
      [],
    );
  };
  await signUp(page, uniqueEmail());
  await expect(page.getByRole("heading", { name: "Create your organization" })).toBeVisible();
  await check();
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByText("Enter an organization name")).toBeVisible();
  await check();
});

test("a second organization via the switcher, then switching back", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await createOrganization(page, first.name, `${first.slug}-b`);
  await expect(page.getByText(`${first.name} · Owner`, { exact: true })).toBeVisible();

  await openSwitcher(page);
  await page.getByRole("menuitem", { name: "Create organization" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { name: "Create an organization" })).toBeVisible();

  await createOrganization(page, second.name, second.slug);
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText(`${second.name} · Owner`, { exact: true })).toBeVisible();

  await openSwitcher(page);
  await page.getByRole("menuitem", { name: new RegExp(first.name) }).click();
  await expect(page.getByText(`${first.name} · Owner`, { exact: true })).toBeVisible();

  // The choice survives a reload (cookie).
  await page.reload();
  await expect(page.getByText(`${first.name} · Owner`, { exact: true })).toBeVisible();
});

test("the switcher works with the keyboard", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await createOrganization(page, first.name, `${first.slug}-k`);
  const trigger = page.getByRole("button", { name: "Switch organization" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Create organization" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "Create organization" })).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("a duplicate slug shows a field error", async ({ page }) => {
  await signUp(page, uniqueEmail());
  const slug = `dup-${uniqueSuffix()}`;
  await createOrganization(page, "Original", slug);
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/onboarding");
  await createOrganization(page, "Duplicate", slug);
  await expect(page.getByText("That URL name is already taken")).toBeVisible();
  await expect(page.getByLabel("URL name")).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/onboarding$/);
});

test("signing out still works from the user menu", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  await createOrganization(page, "Bye", `bye-${uniqueSuffix()}`);
  await page.getByRole("button", { name: `Account menu for ${email}` }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("the user menu works with the keyboard and returns focus", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  await createOrganization(page, "Keys", `keys-${uniqueSuffix()}`);

  const trigger = page.getByRole("button", { name: `Account menu for ${email}` });
  await trigger.focus();
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByText(email).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("/onboarding requires sign-in", async ({ page }) => {
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a 100-character unbroken name does not cause horizontal scroll at 390px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, uniqueEmail());
  const name = "W".repeat(100);
  await createOrganization(page, name, `wide-${uniqueSuffix()}`);
  await expect(page.getByText(`${name} · Owner`, { exact: true })).toBeVisible();
  const fits = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
  expect(await fits()).toBe(true);

  await openSwitcher(page);
  await expect(page.getByRole("menuitem", { name: "Create organization" })).toBeVisible();
  expect(await fits()).toBe(true);
  const popup = await page.getByRole("menu").boundingBox();
  expect(popup?.width ?? 0).toBeLessThanOrEqual(390 - 32 + 1);

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.keyboard.press("Escape");
  expect(await fits()).toBe(true);
});
