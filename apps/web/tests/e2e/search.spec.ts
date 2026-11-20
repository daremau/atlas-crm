import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiCreateCompany,
  apiCreateContact,
  apiCreateDeal,
  createOrganization,
  signUp,
  uniqueEmail,
  uniqueSuffix,
  waitForAnimations,
} from "./helpers";

interface Setup {
  email: string;
  slug: string;
  dealId: string;
}

/** Signs up an owner with a fresh organization, then seeds one hit per result group. */
async function ownerWithSeededOrg(page: Page): Promise<Setup> {
  const email = uniqueEmail();
  const slug = `gs-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Search ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  await apiCreateCompany(email, slug, { name: "Palette Acme Co" });
  await apiCreateContact(email, slug, {
    firstName: "Paloma",
    lastName: "Palette",
    email: "paloma@palette.example",
  });
  const deal = await apiCreateDeal(email, slug, { name: "Palette Renewal" });
  return { email, slug, dealId: deal.id };
}

async function openPalette(page: Page): Promise<void> {
  // The hotkey can land before hydration attaches the listener on a loaded-down page;
  // retry the whole press until the dialog shows (bounded: a genuinely broken palette
  // still fails loudly on the last attempt).
  for (let attempt = 0; ; attempt += 1) {
    await page.keyboard.press("ControlOrMeta+k");
    try {
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
      return;
    } catch (error) {
      if (attempt >= 2) throw error;
    }
  }
}

async function expectNoSeriousAxeViolations(page: Page) {
  await waitForAnimations(page);
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
}

/** Fails the test on any console error, page error, or 5xx while it is attached. */
function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  page.on("response", (response) => {
    if (response.status() >= 500) problems.push(`${String(response.status())} ${response.url()}`);
  });
  return problems;
}

test("palette finds companies, contacts and deals and navigates to a hit", async ({ page }) => {
  const problems = watchForProblems(page);
  const { dealId } = await ownerWithSeededOrg(page);
  await page.goto("/app/companies");
  await expectNoSeriousAxeViolations(page);
  await page.getByRole("button", { name: "Search records", exact: true }).click();
  await page.getByLabel("Search companies, contacts and deals").fill("palette");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Companies" })).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Palette Acme Co/ })).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Paloma Palette/ })).toBeVisible();
  await dialog.getByRole("link", { name: /Palette Renewal/ }).click();
  await expect(page).toHaveURL(new RegExp(`/app/deals/${dealId}`));
  expect(problems).toEqual([]);
});

test("palette shows a hint when empty and a no-matches state", async ({ page }) => {
  const problems = watchForProblems(page);
  await ownerWithSeededOrg(page);
  await page.goto("/app/tasks");
  await openPalette(page);
  await expect(page.getByText("Type to search companies, contacts and deals.")).toBeVisible();
  await page.getByLabel("Search companies, contacts and deals").fill("zzz-no-such-thing");
  await expect(page.getByText(/No matches for/)).toBeVisible();
  expect(problems).toEqual([]);
});

test("palette is keyboard-only operable and clean under axe", async ({ page }) => {
  const problems = watchForProblems(page);
  await ownerWithSeededOrg(page);
  await page.goto("/app/contacts");
  // Focus starts in the page; the hotkey opens the palette from anywhere.
  await openPalette(page);
  const searchbox = page.getByLabel("Search companies, contacts and deals");
  await expect(searchbox).toBeFocused();
  await searchbox.fill("palette");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: /Palette Acme Co/ })).toBeVisible();
  // Tab moves from the input to the first result link; Enter follows it.
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("link", { name: /Palette Acme Co/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/companies\/[0-9a-f-]{36}/);
  // Escape closes and focus returns to the page (the palette is gone).
  await page.goto("/app/deals");
  await openPalette(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expectNoSeriousAxeViolations(page);
  expect(problems).toEqual([]);
});

test("palette has no horizontal overflow at a narrow viewport", async ({ page }) => {
  const problems = watchForProblems(page);
  await ownerWithSeededOrg(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/companies");
  await page.getByRole("button", { name: "Search records", exact: true }).click();
  await page.getByLabel("Search companies, contacts and deals").fill("palette");
  await expect(
    page.getByRole("dialog").getByRole("link", { name: /Paloma Palette/ }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
  await expectNoSeriousAxeViolations(page);
  expect(problems).toEqual([]);
});
