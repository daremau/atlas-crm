import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { createOrganization, signUp, uniqueEmail, uniqueSuffix } from "./helpers";

test("theme selection works with the keyboard and persists across navigation and reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const root = page.locator("html");
  await expect(root).toHaveCSS("color-scheme", "light");

  const switchToDark = page.getByRole("button", { name: "Switch to dark mode" });
  await switchToDark.focus();
  await page.keyboard.press("Enter");
  await expect(root).toHaveCSS("color-scheme", "dark");
  await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeFocused();

  // The saved setting is part of the initial HTML, including on the sign-in screen.
  const signIn = await page.request.get("/sign-in");
  expect(await signIn.text()).toMatch(/<html\b[^>]*\bdata-theme="dark"/);

  await signUp(page, uniqueEmail());
  await expect(root).toHaveCSS("color-scheme", "dark");
  await createOrganization(page, "Theme Co", `theme-${uniqueSuffix()}`);
  await expect(page).toHaveURL(/\/app$/);
  await expect(root).toHaveCSS("color-scheme", "dark");

  const fits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(fits).toBe(true);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations
      .filter(({ impact }) => impact === "serious" || impact === "critical")
      .map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
  ).toEqual([]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(root).toHaveCSS("color-scheme", "light");
  await page.reload();
  await expect(root).toHaveCSS("color-scheme", "light");
  await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();
});
