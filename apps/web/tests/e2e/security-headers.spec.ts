import { expect, test } from "@playwright/test";
import { signUp, uniqueEmail } from "./helpers";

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

/**
 * Session cookies are httpOnly (CRM-060, D-101): stolen by XSS only if script can read them,
 * and it cannot. `secure` applies in production only, so only `httpOnly` is asserted over
 * local http.
 */
test("marks session cookies httpOnly on sign-up", async ({ page }) => {
  await signUp(page, uniqueEmail());
  const session = (await page.context().cookies()).filter((cookie) =>
    cookie.name.includes("-auth-token"),
  );
  expect(session.length).toBeGreaterThan(0);
  for (const cookie of session) {
    expect(cookie.httpOnly, cookie.name).toBe(true);
  }
});
