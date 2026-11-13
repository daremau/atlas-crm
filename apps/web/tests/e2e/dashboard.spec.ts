import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiCreateDeal,
  apiCreateTask,
  apiDefaultPipeline,
  apiMoveDeal,
  createOrganization,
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
  const slug = `db-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Dashboard ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return { email, slug };
}

function isoShift(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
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

test("dashboard shows hand-checked figures, charts and lists", async ({ page }) => {
  const problems = watchForProblems(page);
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Open pipe", value: "1000.50" });
  await apiCreateDeal(email, slug, { name: "Tiny open", value: "0.50" });
  const done = await apiCreateDeal(email, slug, { name: "Won deal", value: "250" });
  const pipeline = await apiDefaultPipeline(email, slug);
  const wonId = pipeline.stages.find((stage) => stage.name === "Won")?.id ?? "";
  await apiMoveDeal(email, slug, done, wonId);
  await apiCreateTask(email, slug, { title: "Overdue task", dueAt: isoShift(-86_400_000) });
  await apiCreateTask(email, slug, { title: "Soon task", dueAt: isoShift(2 * 86_400_000) });

  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  const figures = page.getByRole("region", { name: "Key figures" });
  await expect(figures.getByText("$1,001.00")).toBeVisible();
  await expect(figures.getByText("$250.00")).toBeVisible();
  // Stage counts and revenue months are duplicated in screen-reader tables.
  const stages = page.getByRole("table", { name: "Deals by stage" });
  await expect(stages.getByRole("rowheader", { name: "Lead" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Revenue by month" })).toBeVisible();
  // Lists link to detail pages.
  await page.getByRole("link", { name: "Won deal" }).click();
  await expect(page).toHaveURL(/\/app\/deals\/[0-9a-f-]{36}/);
  await page.goto("/app");
  await page.getByRole("link", { name: "Soon task" }).click();
  await expect(page).toHaveURL(/\/app\/tasks\/[0-9a-f-]{36}/);
  await expectNoSeriousAxeViolations(page);
  expect(problems).toEqual([]);
});

test("empty organization gets zeros and empty states, clean at 390px", async ({ page }) => {
  const problems = watchForProblems(page);
  await ownerWithOrg(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app");
  await expect(page.getByText("$0.00").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Create one" })).toHaveAttribute(
    "href",
    "/app/deals/new",
  );
  await page.getByRole("link", { name: "Create one" }).click();
  await expect(page).toHaveURL(/\/app\/deals\/new$/);
  await page.goto("/app");
  await expect(page.getByRole("link", { name: "Create a task" })).toHaveAttribute(
    "href",
    "/app/tasks/new",
  );
  await page.getByRole("link", { name: "Create a task" }).click();
  await expect(page).toHaveURL(/\/app\/tasks\/new$/);
  await page.goto("/app");
  await expect(page.getByText("Nothing due in the next seven days.")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
  await expectNoSeriousAxeViolations(page);
  expect(problems).toEqual([]);
});
