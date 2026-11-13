import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiCreateCompany,
  apiCreateContact,
  apiCreateDeal,
  apiDefaultPipeline,
  apiUpdateDeal,
  apiUserId,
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
  const slug = `dl-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Deals ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return { email, slug };
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function expectNoSeriousAxeViolations(page: Page) {
  await waitForAnimations(page);
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
}

const dataRows = (page: Page) =>
  page.getByRole("row").filter({ hasNot: page.getByRole("columnheader") });
const companyBox = (page: Page) => page.getByRole("combobox", { name: "Company", exact: true });
const contactBox = (page: Page) => page.getByRole("combobox", { name: /contact$/i });

async function openPicker(box: ReturnType<typeof companyBox>, page: Page, text = "") {
  await box.click();
  if (text !== "") await box.fill(text);
  await expect(page.getByRole("listbox")).toBeVisible();
}

async function pick(box: ReturnType<typeof companyBox>, page: Page, text: string, option: string) {
  await openPicker(box, page, text);
  await page.getByRole("option", { name: option }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
}

test("creating a deal with value 1250.5 shows $1,250.50 on the detail page and in the list", async ({
  page,
}) => {
  await ownerWithOrg(page);
  await page.goto("/app/deals");
  await expect(page.getByRole("heading", { name: "No deals yet" })).toBeVisible();

  await page.getByRole("link", { name: "Create deal" }).first().click();
  await expect(page).toHaveURL(/\/app\/deals\/new$/);
  await expect(page.getByLabel("Owner").locator("option:checked")).toContainText("(you)");
  // The initial stage defaults to the first OPEN stage of the default pipeline.
  await expect(page.getByLabel("Initial stage").locator("option:checked")).toHaveText("Lead");
  await expect(page.getByLabel("Currency")).toHaveValue("USD");
  await page.getByLabel("Name").fill("Big renewal");
  await page.getByLabel("Value").fill("1250.5");
  await page.getByLabel("Expected close date").fill("2027-03-15");
  await page.getByLabel("Description").fill("Renewal for next year");
  await page.getByRole("button", { name: "Create deal" }).click();

  await expect(page).toHaveURL(/\/app\/deals\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Big renewal", level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Deal created" })).toBeVisible();
  await expect(page.getByText("$1,250.50", { exact: true })).toBeVisible();
  await expect(page.getByText("Lead", { exact: true })).toBeVisible();
  await expect(page.getByText("Renewal for next year")).toBeVisible();
  await expect(page.getByText("Stage changes come from the pipeline board")).toHaveCount(0);

  await page.goto("/app/deals");
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first()).toContainText("$1,250.50");
  await expect(dataRows(page).first()).toContainText("Big renewal");
});

test("the largest amount displays exactly; other currencies use their own format", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Huge", value: "999999999999.99" });
  await apiCreateDeal(email, slug, { name: "Euro", value: "10.10", currency: "EUR" });
  await apiCreateDeal(email, slug, { name: "Yen", value: "5000", currency: "JPY" });
  await page.goto("/app/deals");
  await expect(dataRows(page)).toHaveCount(3);
  await expect(dataRows(page).filter({ hasText: "Huge" })).toContainText("$999,999,999,999.99");
  await expect(dataRows(page).filter({ hasText: "Euro" })).toContainText("€10.10");
  await expect(dataRows(page).filter({ hasText: "Yen" })).toContainText("¥5,000");
});

test("invalid amounts show a human error and nothing is created", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/deals/new");
  await page.getByLabel("Name").fill("Bad amounts");
  for (const bad of ["1.234", "-5", "abc", "2000,50"]) {
    await page.getByLabel("Value").fill(bad);
    await page.getByRole("button", { name: "Create deal" }).click();
    await expect(page.getByText("Enter an amount like 1250 or 1250.50")).toBeVisible();
    await expect(page).toHaveURL(/\/app\/deals\/new$/);
  }
  // Grouping commas the user typed are accepted; a blank amount is zero.
  await page.getByLabel("Value").fill("1,250.5");
  await page.getByRole("button", { name: "Create deal" }).click();
  await expect(page.getByText("$1,250.50", { exact: true })).toBeVisible();
});

test("the form reports a missing name in plain language", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/deals/new");
  await page.getByRole("button", { name: "Create deal" }).click();
  await expect(page.getByText("Enter a deal name")).toBeVisible();
  await expect(page.getByLabel("Name")).toBeFocused();
});

test("the contact picker narrows to the chosen company, and can be widened", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const acme = await apiCreateCompany(email, slug, { name: "Acme Corp" });
  await apiCreateCompany(email, slug, { name: "Globex" });
  await apiCreateContact(email, slug, { firstName: "Alice", lastName: "Acme", companyId: acme.id });
  await apiCreateContact(email, slug, { firstName: "Bob", lastName: "Nowhere" });

  await page.goto("/app/deals/new");
  await page.getByLabel("Name").fill("With people");
  await pick(companyBox(page), page, "acme", "Acme Corp");
  await expect(companyBox(page)).toHaveValue("Acme Corp");

  await openPicker(contactBox(page), page);
  await expect(page.getByRole("option", { name: /Alice Acme/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Bob Nowhere/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByLabel("Search contacts at any company").check();
  await openPicker(contactBox(page), page);
  await expect(page.getByRole("option", { name: /Bob Nowhere/ })).toBeVisible();
  await page.getByRole("option", { name: /Bob Nowhere/ }).click();
  await expect(contactBox(page)).toHaveValue("Bob Nowhere");

  await page.getByRole("button", { name: "Create deal" }).click();
  await expect(page.getByRole("heading", { name: "With people", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Acme Corp" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Bob Nowhere" })).toBeVisible();
});

test("filters combine, the stage list follows the pipeline, and Clear filters resets them", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const rae = await seedMember(slug, "Rae Rep", "SALES_REP");
  const me = await apiUserId(email);
  const pipeline = await apiDefaultPipeline(email, slug);
  const stage = (name: string) => {
    const found = pipeline.stages.find((candidate) => candidate.name === name);
    if (found === undefined) throw new Error(`no stage ${name}`);
    return found.id;
  };
  const acme = await apiCreateCompany(email, slug, { name: "Acme Corp" });
  const alice = await apiCreateContact(email, slug, { firstName: "Alice", companyId: acme.id });
  await apiCreateDeal(email, slug, {
    name: "Mine open",
    ownerId: me,
    companyId: acme.id,
    primaryContactId: alice.id,
  });
  await apiCreateDeal(email, slug, {
    name: "Rae proposal",
    ownerId: rae.id,
    stageId: stage("Proposal"),
  });
  await apiCreateDeal(email, slug, { name: "Rae won", ownerId: rae.id, stageId: stage("Won") });
  await apiCreateDeal(email, slug, { name: "Rae lost", ownerId: rae.id, stageId: stage("Lost") });
  await apiCreateDeal(email, slug, { name: "Gone", ownerId: me });
  await page.goto("/app/deals");
  await expect(dataRows(page)).toHaveCount(5);

  // Pipeline -> stage dependency: no stage choices until a pipeline is picked.
  await expect(page.getByLabel("Stage", { exact: true })).toBeDisabled();
  await page.getByLabel("Pipeline").selectOption({ index: 1 });
  await expect(page).toHaveURL(/pipelineId=/);
  await expect(page.getByLabel("Stage", { exact: true })).toBeEnabled();
  await page.getByLabel("Stage", { exact: true }).selectOption({ label: "Proposal" });
  await expect(page).toHaveURL(/stageId=/);
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first()).toContainText("Rae proposal");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/deals$/);
  await expect(dataRows(page)).toHaveCount(5);
  await expect(page.getByLabel("Stage", { exact: true })).toBeDisabled();

  // Status.
  await page.getByLabel("Status").selectOption("won");
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first()).toContainText("Rae won");
  await page.getByLabel("Status").selectOption("lost");
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first()).toContainText("Rae lost");
  await page.getByLabel("Status").selectOption("open");
  await expect(dataRows(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/deals$/);

  // Owner.
  await page.getByLabel("Owner").selectOption("me");
  await expect(page).toHaveURL(/owner=me/);
  await expect(dataRows(page)).toHaveCount(2);
  await page.getByLabel("Owner").selectOption({ label: "Rae Rep" });
  await expect(dataRows(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/deals$/);

  // Company and contact.
  await pick(companyBox(page), page, "acme", "Acme Corp");
  await expect(page).toHaveURL(new RegExp(`companyId=${acme.id}`));
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first()).toContainText("Mine open");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/deals$/);
  await expect(companyBox(page)).toHaveValue("");
  await expect(dataRows(page)).toHaveCount(5);
  await pick(page.getByRole("combobox", { name: "Contact", exact: true }), page, "alice", "Alice");
  await expect(page).toHaveURL(new RegExp(`contactId=${alice.id}`));
  await expect(dataRows(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/deals$/);

  // Search.
  await page.getByRole("searchbox", { name: "Search deals" }).fill("proposal");
  await expect(page).toHaveURL(/q=proposal/);
  await expect(dataRows(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/deals$/);
  await expect(dataRows(page)).toHaveCount(5);
});

test("archived filter and the archive/unarchive flow with confirmation", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Archive Me", value: "10" });
  await apiCreateDeal(email, slug, { name: "Stays" });
  await page.goto(`/app/deals/${deal.id}`);

  await page.getByRole("button", { name: "Archive" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Archive Archive Me?")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive deal" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Deal archived" })).toBeVisible();
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();

  await page.goto("/app/deals");
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Archive Me" })).toHaveCount(0);
  await page.getByLabel("Archive", { exact: true }).selectOption("archived");
  await expect(page).toHaveURL(/archived=archived/);
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first().getByText("Archived", { exact: true })).toBeVisible();
  await page.getByLabel("Archive", { exact: true }).selectOption("all");
  await expect(dataRows(page)).toHaveCount(2);

  await page.getByRole("link", { name: "Archive Me" }).click();
  await page.getByRole("button", { name: "Unarchive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Unarchive deal" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Deal unarchived" })).toBeVisible();
});

test("sorting by value flips the order; Next page follows the cursor", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  for (let start = 0; start < 30; start += 10) {
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        apiCreateDeal(email, slug, {
          name: `Bulk ${String(start + i).padStart(2, "0")}`,
          value: String(start + i + 1),
        }),
      ),
    );
  }
  await page.goto("/app/deals");
  await expect(dataRows(page)).toHaveCount(25);
  await expect(page.getByText("there is no page count")).toBeVisible();

  const valueHeader = page.getByRole("columnheader", { name: "Value" });
  await valueHeader.getByRole("button").click();
  await expect(page).toHaveURL(/sort=value/);
  const first = async () => (await dataRows(page).first().innerText()).trim();
  // Whichever direction the first click chose, a second click reverses it.
  const dirAfterFirst = new URL(page.url()).searchParams.get("dir");
  const firstValue = dirAfterFirst === "asc" ? "$1.00" : "$30.00";
  await expect.poll(first).toContain(firstValue);
  await valueHeader.getByRole("button").click();
  await expect(valueHeader).toHaveAttribute(
    "aria-sort",
    dirAfterFirst === "asc" ? "descending" : "ascending",
  );
  await expect.poll(first).toContain(dirAfterFirst === "asc" ? "$30.00" : "$1.00");

  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(dataRows(page)).toHaveCount(5);
  await expect(page.getByRole("link", { name: "Next page" })).toHaveCount(0);
  await page.getByRole("link", { name: "Back to first page" }).click();
  await expect(dataRows(page)).toHaveCount(25);
});

test("editing sends only what changed with the version; a stale save shows the conflict and keeps the input", async ({
  page,
  browser,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Shared", value: "100" });
  const url = `/app/deals/${deal.id}`;

  await page.goto(url);
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByText("Stage changes come from the pipeline board")).toBeVisible();
  await expect(page.getByLabel("Pipeline")).toHaveCount(0);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("You haven't changed anything yet.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  try {
    await signIn(pageB, email);
    await page.goto(url);
    await pageB.goto(url);
    await pageB.getByRole("button", { name: "Edit" }).click();

    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Name").fill("Shared (A)");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { name: "Shared (A)", level: 1 })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Changes saved" })).toBeVisible();

    await pageB.getByLabel("Name").fill("Shared (B)");
    await pageB.getByRole("button", { name: "Save changes" }).click();
    await expect(
      pageB.getByRole("heading", { name: "This deal changed since you opened it" }),
    ).toBeFocused();
    await expect(pageB.getByLabel("Name")).toHaveValue("Shared (B)");

    await pageB
      .getByRole("button", { name: "Discard my changes and load the latest version" })
      .click();
    await expect(pageB.getByLabel("Name")).toHaveValue("Shared (A)");
    await pageB.getByLabel("Name").fill("Shared (merged)");
    await pageB.getByLabel("Value").fill("2500");
    await pageB.getByRole("button", { name: "Save changes" }).click();
    await expect(pageB.getByRole("heading", { name: "Shared (merged)", level: 1 })).toBeVisible();
    await expect(pageB.getByText("$2,500.00", { exact: true })).toBeVisible();
  } finally {
    await contextB.close();
  }
});

test("a sales rep edits their own deal with a fixed owner, and sees no controls on a manager's deal", async ({
  page,
  browser,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const rae = await seedMember(slug, "Rae Rep", "SALES_REP");
  const raeId = rae.id;
  const own = await apiCreateDeal(email, slug, { name: "Rae's deal", ownerId: raeId });
  const theirs = await apiCreateDeal(email, slug, { name: "Manager deal" });

  const other = await browser.newContext();
  const raePage = await other.newPage();
  try {
    await signIn(raePage, rae.email);
    await raePage.goto("/app/deals/new");
    await expect(raePage.getByLabel("Owner")).toBeDisabled();
    await expect(raePage.getByLabel("Owner").locator("option:checked")).toHaveText("Me");
    await expect(raePage.getByText("Only a manager can give a deal to someone else")).toBeVisible();

    await raePage.goto(`/app/deals/${own.id}`);
    await raePage.getByRole("button", { name: "Edit" }).click();
    await expect(raePage.getByLabel("Owner")).toBeDisabled();
    await raePage.getByLabel("Name").fill("Rae's deal v2");
    await raePage.getByRole("button", { name: "Save changes" }).click();
    await expect(raePage.getByRole("heading", { name: "Rae's deal v2", level: 1 })).toBeVisible();

    await raePage.goto(`/app/deals/${theirs.id}`);
    await expect(raePage.getByRole("heading", { name: "Manager deal", level: 1 })).toBeVisible();
    await expect(raePage.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(raePage.getByRole("button", { name: "Archive" })).toHaveCount(0);
    await expect(
      raePage.getByText("Only the owner or a manager can edit this deal."),
    ).toBeVisible();

    // The API is the real gate: the form still open after ownership moved gets a friendly refusal.
    await raePage.goto(`/app/deals/${own.id}`);
    await raePage.getByRole("button", { name: "Edit" }).click();
    const latest = await apiUpdateDeal(
      email,
      slug,
      { ...own, version: own.version + 1 },
      {
        ownerId: null,
      },
    );
    expect(latest.version).toBeGreaterThan(own.version);
    await raePage.getByLabel("Name").fill("Hijack");
    await raePage.getByRole("button", { name: "Save changes" }).click();
    await expect(
      raePage.getByText(
        "You do not have permission to change this deal. Only its owner or a manager can.",
      ),
    ).toBeVisible();
  } finally {
    await other.close();
  }
});

test("company and contact pages list their deals and Add deal preselects them", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const acme = await apiCreateCompany(email, slug, { name: "Acme Corp" });
  const empty = await apiCreateCompany(email, slug, { name: "Empty Inc" });
  const alice = await apiCreateContact(email, slug, { firstName: "Alice", companyId: acme.id });
  await apiCreateDeal(email, slug, {
    name: "Acme deal",
    value: "42",
    companyId: acme.id,
    primaryContactId: alice.id,
  });
  await apiCreateDeal(email, slug, { name: "Elsewhere deal" });

  await page.goto(`/app/companies/${acme.id}`);
  const section = page.getByRole("region", { name: "Deals" });
  await expect(section.getByRole("link", { name: "Acme deal" })).toBeVisible();
  await expect(section.getByText("$42.00")).toBeVisible();
  await expect(section.getByRole("link", { name: "Elsewhere deal" })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "View all" })).toHaveAttribute(
    "href",
    `/app/deals?companyId=${acme.id}`,
  );
  await section.getByRole("link", { name: "Add deal" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/deals/new\\?companyId=${acme.id}$`));
  await expect(companyBox(page)).toHaveValue("Acme Corp");

  await page.goto(`/app/contacts/${alice.id}`);
  const contactSection = page.getByRole("region", { name: "Deals" });
  await expect(contactSection.getByRole("link", { name: "Acme deal" })).toBeVisible();
  await expect(contactSection.getByRole("link", { name: "View all" })).toHaveAttribute(
    "href",
    `/app/deals?contactId=${alice.id}`,
  );
  await contactSection.getByRole("link", { name: "Add deal" }).click();
  await expect(contactBox(page)).toHaveValue("Alice");

  await page.goto(`/app/companies/${empty.id}`);
  await expect(page.getByText("No deals for this company yet.")).toBeVisible();
});

test("an unknown deal id shows a friendly not-found page", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/deals/7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d");
  await expect(page.getByRole("heading", { name: "Deal not found" })).toBeVisible();
  await page.getByRole("link", { name: "Back to deals" }).click();
  await expect(page).toHaveURL(/\/app\/deals$/);
});

test("the detail page exposes a breadcrumb trail with the list as parent", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Crumb Deal" });
  await page.goto(`/app/deals/${deal.id}`);

  const trail = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(trail).toBeVisible();
  await expect(trail.getByRole("link", { name: "Deals" })).toHaveAttribute("href", "/app/deals");
  await expect(trail.getByText("Crumb Deal", { exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("phone width: no sideways scroll with long names and a 15-digit value; pickers fit", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, {
    name: "A very long company name that keeps going and going without any natural break points whatsoever",
  });
  const deal = await apiCreateDeal(email, slug, {
    name: "Averyveryveryverylongdealnamewithoutanybreaksatallandthenevenmoretextafterthat",
    value: "999999999999.99",
    companyId: company.id,
  });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/app/deals");
  await expect(page.getByRole("link", { name: /Averyvery/ }).first()).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.goto(`/app/deals/${deal.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Edit" }).click();
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.goto("/app/deals/new");
  expect(await noHorizontalScroll(page)).toBe(true);
  await openPicker(companyBox(page), page);
  await expect(page.getByRole("option").first()).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  const popup = await page.getByRole("listbox").evaluate((el) => {
    const box = el.closest("[data-slot=combobox-content]")?.getBoundingClientRect();
    return box === undefined ? null : { left: box.left, right: box.right };
  });
  expect(popup).not.toBeNull();
  expect(popup?.left).toBeGreaterThanOrEqual(0);
  expect(popup?.right).toBeLessThanOrEqual(390);
});

test("no serious accessibility violations on list, form (combobox open), detail and dialog", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Axe Co" });
  await apiCreateContact(email, slug, {
    firstName: "Axe",
    lastName: "Person",
    companyId: company.id,
  });
  const deal = await apiCreateDeal(email, slug, {
    name: "Axe deal",
    value: "100",
    companyId: company.id,
  });

  await page.goto("/app/deals");
  await expect(page.getByRole("link", { name: "Axe deal" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.goto("/app/deals/new");
  await page.getByRole("button", { name: "Create deal" }).click();
  await expect(page.getByText("Enter a deal name")).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await openPicker(companyBox(page), page);
  await expect(page.getByRole("option", { name: "Axe Co" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.keyboard.press("Escape");

  await page.goto(`/app/deals/${deal.id}`);
  await expect(page.getByRole("heading", { name: "Axe deal", level: 1 })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit deal" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.keyboard.press("Escape");

  await page.goto(`/app/companies/${company.id}`);
  await expect(page.getByRole("region", { name: "Deals" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  // Phone width, contact picker open: nothing focusable may stay inside an aria-hidden region.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/app/deals/new?companyId=${company.id}`);
  await openPicker(contactBox(page), page);
  await expectNoSeriousAxeViolations(page);
  await page.keyboard.press("Escape");
  await openPicker(companyBox(page), page);
  await expectNoSeriousAxeViolations(page);
});

test("keyboard only: create a deal with a company and contact", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Keyboard Co" });
  await apiCreateContact(email, slug, {
    firstName: "Kay",
    lastName: "Board",
    companyId: company.id,
  });
  await page.goto("/app/deals");

  await page.getByRole("link", { name: "Create deal" }).first().focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/deals\/new$/);

  await page.getByLabel("Name").focus();
  await page.keyboard.type("Keyboard deal");
  await companyBox(page).focus();
  await page.keyboard.type("keyb");
  await expect(page.getByRole("option", { name: "Keyboard Co" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(companyBox(page)).toHaveValue("Keyboard Co");

  await contactBox(page).focus();
  await page.keyboard.type("kay");
  await expect(page.getByRole("option", { name: /Kay Board/ })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(contactBox(page)).toHaveValue("Kay Board");

  await page.getByRole("button", { name: "Create deal" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Keyboard deal", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Keyboard Co" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Kay Board" })).toBeVisible();
});

test("the sidebar marks Deals as the current section", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/deals");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Deals" })).toHaveAttribute("aria-current", "page");
});
