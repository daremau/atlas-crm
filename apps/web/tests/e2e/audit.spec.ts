import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiCreateCompany,
  createOrganization,
  seedMember,
  signIn,
  signUp,
  uniqueEmail,
  uniqueSuffix,
  waitForAnimations,
} from "./helpers";

interface Setup {
  email: string;
  slug: string;
}

/** Signs up an owner with a fresh organization; lands on /app. */
async function ownerWithOrg(page: Page): Promise<Setup> {
  const email = uniqueEmail();
  const slug = `au-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Audit ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return { email, slug };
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

const auditRows = (page: Page) =>
  page.getByRole("row").filter({ hasNot: page.getByRole("columnheader") });

test("audit log lists actions, filters narrow them, and rows expand to diffs", async ({ page }) => {
  const problems = watchForProblems(page);
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Audit Seas" });
  await page.goto("/app/audit");
  await expect(page.getByRole("heading", { name: "Audit log", level: 1 })).toBeVisible();
  await expect(auditRows(page).filter({ hasText: "company.created" })).toHaveCount(1, {
    timeout: 20000,
  });
  // Entity filter narrows to company rows.
  await page.getByLabel("Entity").selectOption("company");
  await page.waitForURL(/entityType=company/);
  await expect(auditRows(page).filter({ hasText: "organization.created" })).toHaveCount(0);
  // Expanding a row shows the before/after diff.
  await page
    .getByRole("row", { name: /company\.created/ })
    .getByRole("button", { name: /details of company\.created/i })
    .click();
  await expect(page.getByRole("cell", { name: "Audit Seas" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  expect(problems).toEqual([]);
});

test("a sales rep sees the access panel instead of data", async ({ page }) => {
  const problems = watchForProblems(page);
  const { slug } = await ownerWithOrg(page);
  const rep = await seedMember(slug, "Rita Rep", "SALES_REP");
  await page.getByRole("button", { name: /Account menu for/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await signIn(page, rep.email);
  await page.goto("/app/audit");
  await expect(page.getByRole("heading", { name: "Audit log", level: 1 })).toBeVisible();
  await expect(page.getByText("You don't have access to the audit log")).toBeVisible();
  await expect(auditRows(page)).toHaveCount(0);
  await expectNoSeriousAxeViolations(page);
  expect(problems).toEqual([]);
});

test("empty and narrow-viewport states stay clean", async ({ page }) => {
  const problems = watchForProblems(page);
  await ownerWithOrg(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/audit?entityType=task");
  await expect(page.getByText("No events match these filters")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
  await expectNoSeriousAxeViolations(page);
  expect(problems).toEqual([]);
});
