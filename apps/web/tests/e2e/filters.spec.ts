import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiCreateCompany,
  apiCreateDeal,
  apiDefaultPipeline,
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
  const slug = `ft-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Filters ${slug}`, slug);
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

const dataRows = (page: Page) =>
  page.getByRole("row").filter({ hasNot: page.getByRole("columnheader") });

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/**
 * Fills a filter field and tabs out: the blur flush commits synchronously, so the test never
 * depends on the debounce timer surviving a remount.
 */
async function fillFilter(page: Page, label: string, value: string): Promise<void> {
  await page.getByLabel(label).fill(value);
  await page.keyboard.press("Tab");
}

/**
 * Date inputs get their value through the native setter plus a real `InputEvent`: React tracks
 * input values, and a plain programmatic set updates the tracker too, so React then ignores the
 * event as "unchanged" (the value shows but nothing commits — flakily, depending on tracker
 * state). The native setter bypasses the tracker, so the event always fires `onChange`, which
 * commits immediately for dates. Real users are unaffected.
 */
async function fillDateFilter(page: Page, label: string, value: string): Promise<void> {
  const param = label === "Closing from" ? "closeFrom" : "closeTo";
  const changed = new RegExp(`${param}=${value}`);
  // The synthetic input event can land before hydration attaches listeners, in which case
  // nothing commits. Retry the whole fill a bounded number of times; a genuinely broken
  // commit still fails loudly on the last attempt.
  for (let attempt = 0; ; attempt += 1) {
    const input = page.getByLabel(label);
    await input.evaluate((element, text) => {
      const field = element as HTMLInputElement;
      field.focus();
      // eslint-disable-next-line @typescript-eslint/unbound-method -- `set` is explicitly bound to the field below.
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      if (setter === undefined) throw new Error("no native value setter");
      setter.call(field, text);
      field.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true }));
    }, value);
    try {
      await page.waitForURL(changed, { timeout: 10_000 });
      return;
    } catch (error) {
      if (attempt >= 2) throw error;
    }
  }
}

test("value range filters narrow the deals server-side", async ({ page }) => {
  const problems = watchForProblems(page);
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Cheap", value: "10" });
  await apiCreateDeal(email, slug, { name: "Mid", value: "50" });
  await apiCreateDeal(email, slug, { name: "Steep", value: "200" });
  await page.goto("/app/deals");
  await expect(dataRows(page)).toHaveCount(3, { timeout: 20000 });
  await fillFilter(page, "Min value", "20");
  await page.waitForURL(/minValue=20/);
  await expect(dataRows(page).filter({ hasText: "Mid" })).toHaveCount(1, { timeout: 20000 });
  await expect(dataRows(page)).toHaveCount(2, { timeout: 20000 });
  await fillFilter(page, "Max value", "100");
  await page.waitForURL(/maxValue=100/);
  await expect(dataRows(page)).toHaveCount(1, { timeout: 20000 });
  // An invalid bound is dropped from the URL instead of breaking the list; the
  // remaining maxValue=100 still applies (Cheap and Mid).
  await fillFilter(page, "Min value", "abc");
  await page.waitForFunction(() => !new URL(window.location.href).searchParams.has("minValue"));
  await expect(dataRows(page)).toHaveCount(2, { timeout: 20000 });
  expect(problems).toEqual([]);
});

test("keyboard only: tab to a filter, type, and Tab out to commit", async ({ page }) => {
  const problems = watchForProblems(page);
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Keyboard Cheap", value: "10" });
  await apiCreateDeal(email, slug, { name: "Keyboard Steep", value: "200" });
  await page.goto("/app/deals");
  await expect(dataRows(page)).toHaveCount(2, { timeout: 20000 });

  await page.getByLabel("Min value").focus();
  await expect(page.getByLabel("Min value")).toBeFocused();
  await page.keyboard.type("100");
  // Blur commits synchronously (no debounce to race): Tab moves on and the URL updates.
  await page.keyboard.press("Tab");
  await page.waitForURL(/minValue=100/);
  await expect(dataRows(page).filter({ hasText: "Keyboard Steep" })).toHaveCount(1, {
    timeout: 20000,
  });
  expect(problems).toEqual([]);
});

test("close-date range filters narrow the deals server-side", async ({ page }) => {
  const problems = watchForProblems(page);
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Spring", expectedCloseDate: "2027-03-15" });
  await apiCreateDeal(email, slug, { name: "Summer", expectedCloseDate: "2027-07-15" });
  await apiCreateDeal(email, slug, { name: "Dateless" });
  await page.goto("/app/deals");
  await expect(dataRows(page)).toHaveCount(3, { timeout: 20000 });
  await fillDateFilter(page, "Closing from", "2027-06-01");
  await page.waitForURL(/closeFrom=2027-06-01/);
  await expect(dataRows(page).filter({ hasText: "Summer" })).toHaveCount(1, { timeout: 20000 });
  await expect(dataRows(page)).toHaveCount(1, { timeout: 20000 });
  await fillDateFilter(page, "Closing to", "2027-12-31");
  await page.waitForURL(/closeTo=2027-12-31/);
  await expect(dataRows(page)).toHaveCount(1, { timeout: 20000 });
  expect(problems).toEqual([]);
});

test("invalid filter values normalize the URL instead of filtering silently", async ({ page }) => {
  const problems = watchForProblems(page);
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Normal Co" });
  // N-2: a bad company id is dropped from the contacts URL.
  await page.goto("/app/contacts?companyId=nope");
  await page.waitForFunction(() => !new URL(window.location.href).searchParams.has("companyId"));
  await expect(page.getByRole("heading", { name: "Contacts", level: 1 })).toBeVisible();
  // F6: a stage from another pipeline is dropped from the deals URL.
  const pipeline = await apiDefaultPipeline(email, slug);
  await page.goto(
    `/app/deals?pipelineId=${pipeline.id}&stageId=00000000-0000-4000-8000-000000000000`,
  );
  await page.waitForFunction(() => {
    const params = new URL(window.location.href).searchParams;
    return params.has("pipelineId") && !params.has("stageId");
  });
  await expect(page.getByRole("heading", { name: "Deals", level: 1 })).toBeVisible();
  expect(problems).toEqual([]);
});

test("board Create deal preselects the viewed pipeline and industry matches case-insensitively", async ({
  page,
}) => {
  const problems = watchForProblems(page);
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Retail Co", industry: "Retail" });
  const pipeline = await apiDefaultPipeline(email, slug);
  await page.goto("/app/deals/board");
  const createHref = await page
    .getByRole("link", { name: "Create deal" })
    .first()
    .getAttribute("href");
  expect(createHref).toBe(`/app/deals/new?pipelineId=${pipeline.id}`);
  await page.getByRole("link", { name: "Create deal" }).first().click();
  await expect(page).toHaveURL(/\/app\/deals\/new\?pipelineId=/);
  await expect(page.getByLabel("Pipeline")).toHaveValue(pipeline.id);
  // Industry filter is an exact but case-insensitive match.
  await page.goto("/app/companies");
  await fillFilter(page, "Industry", "retail");
  await page.waitForURL(/industry=retail/);
  await expect(page.getByRole("link", { name: "Retail Co" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  expect(problems).toEqual([]);
});

test("phone width: filters apply without sideways scrolling", async ({ page }) => {
  const problems = watchForProblems(page);
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Cheap", value: "10" });
  await apiCreateDeal(email, slug, { name: "Steep", value: "200" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/deals");
  // Phone width renders cards instead of the table.
  await expect(page.getByRole("link", { name: "Steep" })).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();
  expect(await noHorizontalScroll(page)).toBe(true);

  // The filter grid collapses to one column and stays usable: narrowing works.
  await fillFilter(page, "Min value", "100");
  await page.waitForURL(/minValue=100/);
  await expect(page.getByRole("link", { name: "Steep" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Cheap" })).toHaveCount(0);
  expect(await noHorizontalScroll(page)).toBe(true);
  expect(problems).toEqual([]);
});
