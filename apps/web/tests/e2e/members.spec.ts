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
} from "./helpers";

/** Signs up an owner with a fresh organization and opens the members page. */
async function ownerWithOrg(page: Page) {
  const slug = `mem-${uniqueSuffix()}`;
  await signUp(page, uniqueEmail());
  await createOrganization(page, `Members ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return slug;
}

async function openMembers(page: Page) {
  // Below 1024px the navigation lives in a sheet behind the menu button.
  const menu = page.getByRole("button", { name: "Open menu" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/app\/settings\/members$/);
  await expect(page.getByRole("heading", { name: "Members" })).toBeVisible();
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("the owner sees themselves as Owner and marked as You", async ({ page }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const self = page.getByRole("listitem").filter({ hasText: "E2E User" });
  await expect(self.getByText("You", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Role for E2E User")).toHaveValue("OWNER");
});

test("changing a member's role updates the row and survives a reload", async ({ page }) => {
  const slug = await ownerWithOrg(page);
  const name = `Rae ${uniqueSuffix()}`;
  await seedMember(slug, name, "SALES_REP");
  await openMembers(page);

  const select = page.getByLabel(`Role for ${name}`);
  await expect(select).toHaveValue("SALES_REP");
  await select.selectOption("MANAGER");
  await expect(select).toHaveValue("MANAGER");
  await page.reload();
  await expect(page.getByLabel(`Role for ${name}`)).toHaveValue("MANAGER");
});

test("removing a member goes through a confirmation dialog", async ({ page }) => {
  const slug = await ownerWithOrg(page);
  const name = `Rem ${uniqueSuffix()}`;
  await seedMember(slug, name, "SALES_REP");
  await openMembers(page);

  await page.getByRole("button", { name: `Remove ${name}` }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText(`Remove ${name}?`)).toBeVisible();

  // Cancelling keeps the member.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel(`Role for ${name}`)).toBeVisible();

  await page.getByRole("button", { name: `Remove ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove member" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page.getByLabel(`Role for ${name}`)).toHaveCount(0);
  await expect(page.getByText(name)).toHaveCount(0);
});

test("the dialog works with the keyboard and returns focus", async ({ page }) => {
  const slug = await ownerWithOrg(page);
  const name = `Key ${uniqueSuffix()}`;
  await seedMember(slug, name, "SALES_REP");
  await openMembers(page);

  const remove = page.getByRole("button", { name: `Remove ${name}` });
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  // Focus stays inside the dialog.
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest("[role=alertdialog]") !== null))
    .toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(remove).toBeFocused();
});

test("demoting yourself as the last owner shows a plain-language message", async ({ page }) => {
  await ownerWithOrg(page);
  await openMembers(page);

  await page.getByLabel("Role for E2E User").selectOption("ADMIN");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("You will lose the ability to manage members.")).toBeVisible();
  await dialog.getByRole("button", { name: "Change my role" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: "at least one owner" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("LAST_OWNER");
  await expect(page.getByLabel("Role for E2E User")).toHaveValue("OWNER");
});

test("keyboard only: tab through the invite form and invite a member", async ({ page }) => {
  await ownerWithOrg(page);
  await openMembers(page);

  await page.getByLabel("Email", { exact: true }).focus();
  await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
  const address = uniqueEmail();
  await page.keyboard.type(address);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Role", { exact: true })).toBeFocused();
  // Native select: one ArrowDown moves from the default to the next role.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Create invitation" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText(`Invitation link for ${address}`)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: address })).toBeVisible();
});

test("a sales rep sees the list without any manage controls", async ({ page, browser }) => {
  const slug = await ownerWithOrg(page);
  const name = `Viewer ${uniqueSuffix()}`;
  const rep = await seedMember(slug, name, "SALES_REP");

  const context = await browser.newContext();
  const repPage = await context.newPage();
  await signIn(repPage, rep.email);
  await openMembers(repPage);
  await expect(repPage.getByRole("listitem").filter({ hasText: "E2E User" })).toBeVisible();
  await expect(repPage.getByText("Owner", { exact: true })).toBeVisible();
  await expect(repPage.getByRole("combobox")).toHaveCount(0);
  await expect(repPage.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await context.close();
});

test("no horizontal scroll at 390px with long names and manage controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const slug = await ownerWithOrg(page);
  await seedMember(slug, "W".repeat(90), "MANAGER");
  await openMembers(page);
  await expect(page.getByLabel(`Role for ${"W".repeat(90)}`)).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.getByRole("button", { name: `Remove ${"W".repeat(90)}` }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  const box = await page.getByRole("alertdialog").boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(390 - 32 + 1);
});

test("the members page requires sign-in", async ({ page }) => {
  await page.goto("/app/settings/members");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("the confirm dialog traps focus in both directions", async ({ page }) => {
  const slug = await ownerWithOrg(page);
  const name = `Trap ${uniqueSuffix()}`;
  await seedMember(slug, name, "SALES_REP");
  await openMembers(page);

  await page.getByRole("button", { name: `Remove ${name}` }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  // Base UI parks focus on an internal guard for a frame before wrapping it back into the dialog.
  const inside = () =>
    expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.closest("[role=alertdialog]") !== null),
      )
      .toBe(true);
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(key);
      await inside();
    }
  }
});

test("a long row keeps its name readable at 1440px when an error shows", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ownerWithOrg(page);
  await openMembers(page);
  await page.getByLabel("Role for E2E User").selectOption("ADMIN");
  await page.getByRole("alertdialog").getByRole("button", { name: "Change my role" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "at least one owner" })).toBeVisible();
  const box = await page
    .getByRole("main")
    .getByRole("listitem")
    .first()
    .locator("> div")
    .first()
    .boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(120);
  expect(await noHorizontalScroll(page)).toBe(true);
});

test("announces successful changes politely", async ({ page }) => {
  const slug = await ownerWithOrg(page);
  const name = `Say ${uniqueSuffix()}`;
  await seedMember(slug, name, "SALES_REP");
  await openMembers(page);
  await page.getByLabel(`Role for ${name}`).selectOption("MANAGER");
  await expect(page.getByRole("status")).toHaveText("Role updated to Manager");
  await page.getByRole("button", { name: `Remove ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove member" }).click();
  await expect(page.getByRole("status")).toHaveText("Member removed");
});

test("the members page has no serious or critical axe violations", async ({ page }) => {
  const slug = await ownerWithOrg(page);
  await seedMember(slug, `Axe ${uniqueSuffix()}`, "MANAGER");
  await openMembers(page);
  await expect(page.getByText("You", { exact: true })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
});

test("controls follow the capabilities from /me: owner sees all, manager none", async ({
  page,
  browser,
}) => {
  const slug = await ownerWithOrg(page);
  const name = `Cap ${uniqueSuffix()}`;
  const manager = await seedMember(slug, name, "MANAGER");

  await openMembers(page);
  await expect(page.getByRole("heading", { name: "Invite a member" })).toBeVisible();
  await expect(page.getByLabel(`Role for ${name}`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Remove ${name}` })).toBeVisible();

  const context = await browser.newContext();
  const managerPage = await context.newPage();
  await signIn(managerPage, manager.email);
  await openMembers(managerPage);
  await expect(managerPage.getByRole("listitem").filter({ hasText: "E2E User" })).toBeVisible();
  await expect(managerPage.getByRole("heading", { name: "Invite a member" })).toHaveCount(0);
  await expect(managerPage.getByRole("heading", { name: "Pending invitations" })).toHaveCount(0);
  await expect(managerPage.getByRole("combobox")).toHaveCount(0);
  await expect(managerPage.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await context.close();
});

test("the remove confirm dialog has no serious or critical axe violations", async ({ page }) => {
  const slug = await ownerWithOrg(page);
  const name = `AxeDlg ${uniqueSuffix()}`;
  await seedMember(slug, name, "SALES_REP");
  await openMembers(page);
  await page.getByRole("button", { name: `Remove ${name}` }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("button", { name: "Remove member" })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
});
