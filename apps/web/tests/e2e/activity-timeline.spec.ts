import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiCreateActivity,
  apiCreateCompany,
  apiCreateContact,
  apiCreateDeal,
  apiDefaultPipeline,
  createOrganization,
  seedMember,
  signIn,
  signUp,
  uniqueEmail,
  uniqueSuffix,
} from "./helpers";

// CRM-027: the activity timeline on deal, contact and company pages (D-063 to D-066).

interface Setup {
  email: string;
  slug: string;
}

async function ownerWithOrg(page: Page): Promise<Setup> {
  const email = uniqueEmail();
  const slug = `tl-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Timeline ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return { email, slug };
}

const section = (page: Page): Locator => page.locator("#activity");
const form = (page: Page): Locator => section(page).getByRole("form", { name: "Log activity" });

/** Selects a type in the segmented radio group (the inputs are visually hidden). */
async function chooseType(page: Page, name: "Note" | "Call" | "Meeting" | "Email") {
  await form(page).getByRole("radio", { name }).check({ force: true });
}

async function log(page: Page, type: "Note" | "Call" | "Meeting" | "Email", text: string) {
  await chooseType(page, type);
  const label = type === "Note" ? "Note" : type === "Email" ? "Email summary" : `${type} summary`;
  await form(page).getByRole("textbox", { name: label }).fill(text);
  const submit = { Note: "Add note", Call: "Log call", Meeting: "Log meeting", Email: "Log email" };
  await form(page).getByRole("button", { name: submit[type] }).click();
}

/** The timeline is server-rendered; wait until React has taken over (times lose their UTC label). */
async function hydrated(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(form(page)).toBeVisible();
}

function watchConsole(page: Page): () => string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    problems.push(`pageerror: ${error.message}`);
  });
  return () => problems;
}

async function noHorizontalScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
}

async function axeClean(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
}

test("a note appears at the top under Today with the author's name and is announced", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Alpha" });
  await page.goto(`/app/deals/${deal.id}`);
  await hydrated(page);

  await expect(section(page).getByText("No activity yet.")).toBeVisible();
  await expect(section(page).getByText("Stage changes appear here automatically.")).toBeVisible();

  await log(page, "Note", "Sent the proposal");
  await expect(form(page).getByRole("status")).toHaveText("Note added");
  await expect(section(page).getByRole("heading", { level: 3, name: "Today" })).toBeVisible();
  const first = section(page).getByRole("listitem").first();
  await expect(first).toContainText("E2E User added a note");
  await expect(first).toContainText("Sent the proposal");
  // The form is reset and focus stays in the text field for the next entry.
  await expect(form(page).getByRole("textbox", { name: "Note" })).toHaveValue("");
  await expect(form(page).getByRole("textbox", { name: "Note" })).toBeFocused();
  // After hydration times are in the browser's zone, without the UTC label.
  await expect(first.locator("time")).not.toContainText("UTC");
});

test("a stage move made on the board shows on the deal timeline", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Mover" });
  const pipeline = await apiDefaultPipeline(email, slug);
  expect(pipeline.stages.length).toBeGreaterThan(1);

  await page.goto("/app/deals/board");
  await page.getByRole("button", { name: "Move Mover" }).click();
  await page.getByRole("menuitem", { name: "Qualified" }).click();
  await expect(
    page.getByRole("region", { name: /Qualified/ }).getByRole("link", { name: "Mover" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Mover" }).click();
  await expect(section(page).getByRole("listitem").first()).toContainText(
    "E2E User moved the deal from Lead to Qualified",
  );
});

test("entries are linked to the page's record and its company and contact (D-064)", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Acme Inc" });
  const contact = await apiCreateContact(email, slug, {
    firstName: "Jane",
    lastName: "Doe",
    companyId: company.id,
  });
  const deal = await apiCreateDeal(email, slug, {
    name: "Big deal",
    companyId: company.id,
    primaryContactId: contact.id,
  });

  // A call on the contact shows on the contact and on its company, not on the deal.
  await page.goto(`/app/contacts/${contact.id}`);
  await hydrated(page);
  await expect(form(page)).toContainText("Also appears on: Acme Inc");
  await log(page, "Call", "Intro call");
  await expect(section(page).getByRole("listitem").first()).toContainText("logged a call");
  await page.goto(`/app/companies/${company.id}`);
  await expect(section(page).getByRole("listitem").first()).toContainText("Intro call");
  await page.goto(`/app/deals/${deal.id}`);
  await expect(section(page).getByText("Intro call")).toHaveCount(0);

  // A meeting on the deal shows on all three.
  await hydrated(page);
  await expect(form(page)).toContainText("Also appears on: Acme Inc · Jane Doe");
  await log(page, "Meeting", "Kick-off meeting");
  await expect(section(page).getByRole("listitem").first()).toContainText("logged a meeting");
  for (const url of [`/app/contacts/${contact.id}`, `/app/companies/${company.id}`]) {
    await page.goto(url);
    await expect(section(page).getByText("Kick-off meeting")).toBeVisible();
  }

  // A company's own note stays on the company.
  await hydrated(page);
  await expect(form(page)).not.toContainText("Also appears on");
  await log(page, "Email", "Sent the contract");
  await expect(section(page).getByText("Sent the contract")).toBeVisible();
  await page.goto(`/app/contacts/${contact.id}`);
  await expect(section(page).getByText("Sent the contract")).toHaveCount(0);
});

test("pages of twenty with Show older activity, Back to latest and a bad cursor", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Busy" });
  const now = Date.now();
  for (let n = 1; n <= 25; n += 1) {
    await apiCreateActivity(email, slug, {
      type: "NOTE",
      body: `Seed note ${String(n)}`,
      dealId: deal.id,
      occurredAt: new Date(now - n * 60_000).toISOString(),
    });
  }
  const url = `/app/deals/${deal.id}`;
  await page.goto(url);
  const items = section(page).getByRole("listitem");
  await expect(items).toHaveCount(20);
  await expect(items.first()).toContainText("Seed note 1");
  await expect(items.last()).toContainText("Seed note 20");

  await section(page).getByRole("link", { name: "Show older activity" }).click();
  await expect(page).toHaveURL(/activityCursor=/);
  await expect(items).toHaveCount(5);
  await expect(items.first()).toContainText("Seed note 21");
  await expect(section(page).getByRole("link", { name: "Show older activity" })).toHaveCount(0);

  // Logging from an older page returns to the latest entries.
  await hydrated(page);
  await log(page, "Note", "Fresh note");
  await expect(page).not.toHaveURL(/activityCursor=/);
  await expect(items.first()).toContainText("Fresh note");

  await page.goto(`${url}?activityCursor=garbage`);
  await expect(page).toHaveURL(new RegExp(`${url}(#activity)?$`));
  await expect(items.first()).toContainText("Fresh note");

  await page.goto(`${url}?activityCursor=${"a".repeat(600)}`);
  await expect(items.first()).toContainText("Fresh note");

  await section(page).getByRole("link", { name: "Show older activity" }).click();
  await section(page).getByRole("link", { name: "Back to latest" }).click();
  await expect(page).not.toHaveURL(/activityCursor=/);
  await expect(items).toHaveCount(20);
});

test("validation: an empty body and a time in the future", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Checked" });
  await page.goto(`/app/deals/${deal.id}`);
  await hydrated(page);

  await form(page).getByRole("button", { name: "Add note" }).click();
  await expect(form(page).getByText("Enter some text")).toBeVisible();
  await expect(form(page).getByRole("textbox", { name: "Note" })).toBeFocused();

  const future = new Date(Date.now() + 2 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const local = `${String(future.getFullYear())}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T10:00`;
  await form(page).getByRole("textbox", { name: "Note" }).fill("From the future");
  await form(page).getByLabel("When").fill(local);
  await form(page).getByRole("button", { name: "Add note" }).click();
  await expect(
    form(page).getByText("That time is in the future. Use a task for upcoming work."),
  ).toBeVisible();
  await expect(section(page).getByText("From the future")).toHaveCount(0);
});

test("a time in the past is kept: the entry sorts and groups by it", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Backdated" });
  await page.goto(`/app/deals/${deal.id}`);
  await hydrated(page);
  await form(page).getByLabel("When").fill("2025-06-10T09:30");
  await log(page, "Note", "An old note");
  await expect(section(page).getByRole("heading", { level: 3, name: "10 Jun 2025" })).toBeVisible();
  await expect(section(page).getByRole("listitem").first().locator("time")).toHaveText("09:30");
});

test("a rep can log on a colleague's deal", async ({ page, browser }) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Owner's deal" });
  const rep = await seedMember(slug, "Rita Rep", "SALES_REP");
  const context = await browser.newContext();
  const repPage = await context.newPage();
  try {
    await signIn(repPage, rep.email);
    await repPage.goto(`/app/deals/${deal.id}`);
    await hydrated(repPage);
    await log(repPage, "Note", "Rep was here");
    await expect(section(repPage).getByRole("listitem").first()).toContainText(
      "Rita Rep added a note",
    );
    // The owner sees the colleague's name.
    await page.goto(`/app/deals/${deal.id}`);
    await expect(section(page).getByRole("listitem").first()).toContainText(
      "Rita Rep added a note",
    );
  } finally {
    await context.close();
  }
});

test("a long body is clamped and expands with the keyboard; long words wrap", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Wordy" });
  const longLines = Array.from({ length: 12 }, (_, n) => `Line ${String(n + 1)}`).join("\n");
  await apiCreateActivity(email, slug, { type: "NOTE", body: longLines, dealId: deal.id });
  await apiCreateActivity(email, slug, {
    type: "NOTE",
    body: `https://example.com/${"very-long-path-".repeat(20)}`,
    dealId: deal.id,
  });
  await page.goto(`/app/deals/${deal.id}`);
  await hydrated(page);

  const toggle = section(page).getByRole("button", { name: "Show more" });
  await expect(toggle).toHaveCount(1);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(section(page).getByText("Line 12")).not.toBeInViewport();
  await toggle.focus();
  await page.keyboard.press("Enter");
  const less = section(page).getByRole("button", { name: "Show less" });
  await expect(less).toHaveAttribute("aria-expanded", "true");
  await expect(section(page).getByText("Line 12")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(section(page).getByRole("button", { name: "Show more" })).toBeVisible();

  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await noHorizontalScroll(page);
  }
});

test("no console errors or hydration warnings; axe is clean on all three pages", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Acme Inc" });
  const contact = await apiCreateContact(email, slug, {
    firstName: "Jane",
    lastName: "Doe",
    companyId: company.id,
  });
  const deal = await apiCreateDeal(email, slug, {
    name: "Axe deal",
    companyId: company.id,
    primaryContactId: contact.id,
  });
  const links = { dealId: deal.id, companyId: company.id, contactId: contact.id };
  // Noon of the previous calendar day in the browser's zone (the test runner's, as no
  // `timezoneId` is set). "Now minus 25 hours" is two days back between 00:00 and 01:00.
  const noonYesterday = new Date();
  noonYesterday.setDate(noonYesterday.getDate() - 1);
  noonYesterday.setHours(12, 0, 0, 0);
  const yesterday = noonYesterday.toISOString();
  await apiCreateActivity(email, slug, { type: "NOTE", body: "A note", ...links });
  await apiCreateActivity(email, slug, {
    type: "CALL",
    body: "A call",
    occurredAt: yesterday,
    ...links,
  });
  await apiCreateActivity(email, slug, { type: "MEETING", body: "A meeting", ...links });
  await apiCreateActivity(email, slug, { type: "EMAIL", body: "An email", ...links });

  const problems = watchConsole(page);
  for (const url of [
    `/app/deals/${deal.id}`,
    `/app/contacts/${contact.id}`,
    `/app/companies/${company.id}`,
  ]) {
    await page.goto(url);
    await hydrated(page);
    await expect(section(page).getByRole("listitem")).toHaveCount(4);
    await expect(section(page).getByRole("heading", { level: 3, name: "Yesterday" })).toBeVisible();
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await noHorizontalScroll(page);
    }
    await axeClean(page);
  }
  expect(problems()).toEqual([]);
});

test.describe("time zones (D-066)", () => {
  test.use({ timezoneId: "Pacific/Auckland" });

  test("the server renders UTC and the browser then shows its own zone, without warnings", async ({
    page,
  }) => {
    const { email, slug } = await ownerWithOrg(page);
    const deal = await apiCreateDeal(email, slug, { name: "Zoned" });
    await apiCreateActivity(email, slug, {
      type: "NOTE",
      body: "Late night",
      dealId: deal.id,
      occurredAt: "2026-01-15T23:30:00.000Z",
    });
    const problems = watchConsole(page);

    // The HTML as the server produced it: UTC, labelled.
    const html = await (await page.request.get(`/app/deals/${deal.id}`)).text();
    expect(html).toContain("23:30 UTC");
    expect(html).toContain("15 Jan 2026");

    await page.goto(`/app/deals/${deal.id}`);
    await hydrated(page);
    // Auckland is UTC+13 in January: 12:30 on the 16th.
    await expect(
      section(page).getByRole("heading", { level: 3, name: "16 Jan 2026" }),
    ).toBeVisible();
    await expect(section(page).getByRole("listitem").first().locator("time")).toHaveText("12:30");
    expect(problems()).toEqual([]);
  });
});
