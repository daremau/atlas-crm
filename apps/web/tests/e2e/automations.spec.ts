import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  createOrganization,
  seedMember,
  signIn,
  signUp,
  uniqueEmail,
  uniqueSuffix,
  waitForAnimations,
} from "./helpers";

async function ownerWithOrg(page: Page): Promise<string> {
  const email = uniqueEmail();
  const slug = `au-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Automations ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return slug;
}

async function expectNoSeriousAxeViolations(page: Page): Promise<void> {
  await waitForAnimations(page);
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("create, toggle, edit and delete an automation rule", async ({ page }) => {
  await ownerWithOrg(page);
  const problems: string[] = [];
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });

  await page.goto("/app/automations");
  await expect(page.getByRole("heading", { name: "Automations", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No automation rules yet" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.getByRole("link", { name: "New rule" }).click();
  await expect(page).toHaveURL(/\/app\/automations\/new$/);
  await expectNoSeriousAxeViolations(page);

  await page.getByLabel("Rule name").fill("Manager review");
  await page.getByLabel("Stage is").selectOption({ index: 1 });
  await page.getByLabel("Value is greater than").fill("20000");
  await page.getByLabel("Create task", { exact: true }).fill("Review the deal");
  await page.getByLabel("Assign to").selectOption("deal_owner");
  await page.getByRole("button", { name: "Create rule" }).click();

  await expect(page).toHaveURL(/\/app\/automations\?notice=created$/);
  await expect(page.getByText("Rule created.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Manager review" })).toBeVisible();
  await expect(page.getByText("Enabled", { exact: true })).toBeVisible();
  await expect(page.getByText(/greater than 20,000\.00/)).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.getByRole("button", { name: "Disable Manager review" }).click();
  await expect(page.getByText("Disabled", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(/\/app\/automations\/[0-9a-f-]+$/);
  await page.getByLabel("Rule name").fill("Manager review updated");
  await page.getByLabel("Create task", { exact: true }).fill("Review carefully");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/app\/automations\?notice=updated$/);
  await expect(page.getByRole("link", { name: "Manager review updated" })).toBeVisible();
  await expect(page.getByText(/Review carefully/)).toBeVisible();

  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("button", { name: "Delete rule" }).click();
  await expect(page).toHaveURL(/\/app\/automations\?notice=deleted$/);
  await expect(page.getByText("Rule deleted.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No automation rules yet" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/automations/new");
  expect(await noHorizontalScroll(page)).toBe(true);
  await expectNoSeriousAxeViolations(page);

  expect(problems).toEqual([]);
});

test("an unknown rule id shows a friendly not-found page", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/automations/7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d");
  await expect(page.getByRole("heading", { name: "Rule not found" })).toBeVisible();
  await page.getByRole("link", { name: "Back to automations" }).click();
  await expect(page).toHaveURL(/\/app\/automations$/);

  await page.goto("/app/automations/not-a-uuid");
  await expect(page.getByRole("heading", { name: "Rule not found" })).toBeVisible();
});

test("keyboard only: tab through the rule form and create a rule", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/automations/new");
  await expect(page.getByRole("heading", { name: "New rule", level: 1 })).toBeVisible();

  await page.getByLabel("Rule name").focus();
  await expect(page.getByLabel("Rule name")).toBeFocused();
  await page.keyboard.type("Keyboard rule");
  // Tab order follows the visual form: name, stage, threshold, action, assignee, submit.
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Stage is")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Value is greater than")).toBeFocused();
  await page.keyboard.type("5000");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Create task", { exact: true })).toBeFocused();
  await page.keyboard.type("Keyboard review");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Task description (optional)")).toBeFocused();
  await page.keyboard.type("Keyboard details");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Assign to")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  // Tab through the remaining action fields (priority, due-in, enabled) to the submit button,
  // whatever they are: the test pins that every stop on the way is keyboard-reachable.
  for (let i = 0; i < 12; i += 1) {
    if (
      await page
        .getByRole("button", { name: "Create rule" })
        .evaluate((el) => el === document.activeElement)
    )
      break;
    await page.keyboard.press("Tab");
  }
  await expect(page.getByRole("button", { name: "Create rule" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/automations\?notice=created$/);
  await expect(page.getByRole("link", { name: "Keyboard rule" })).toBeVisible();
});

test("managers do not see the automations link or controls", async ({ page }) => {
  const slug = await ownerWithOrg(page);
  const manager = await seedMember(slug, "Mia Manager", "MANAGER");

  // The owner is signed in on this page: end that session before signing in as the manager.
  await page.getByRole("button", { name: /Account menu for/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await signIn(page, manager.email);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Automations" })).toHaveCount(0);

  await page.goto("/app/automations");
  await expect(page.getByRole("heading", { name: "You can't manage automations" })).toBeVisible();
  await expect(page.getByRole("link", { name: "New rule" })).toHaveCount(0);
  await expectNoSeriousAxeViolations(page);
});
