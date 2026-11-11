import { expect, test } from "@playwright/test";

/**
 * Security headers (CRM-057, D-098): the landing page is public, so no sign-in is needed.
 * A Content-Security-Policy violation would surface as a console error, which this also
 * asserts empty — the policy is deliberately script/style-free so hydration is untouched.
 */
test("serves global security headers with a clean console", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });

  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  const headers = response?.headers() ?? {};
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["content-security-policy"]).toBe(
    "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(problems).toEqual([]);
});
