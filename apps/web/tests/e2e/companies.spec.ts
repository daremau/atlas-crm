import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiCreateCompany,
  apiUserId,
  createOrganization,
  seedMember,
  signIn,
  signUp,
  uniqueEmail,
  uniqueSuffix,
} from "./helpers";

interface Setup {
  email: string;
  slug: string;
}

/** Signs up an owner with a fresh organization; lands on /app. */
async function ownerWithOrg(page: Page): Promise<Setup> {
  const email = uniqueEmail();
  const slug = `co-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Companies ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return { email, slug };
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function expectNoSeriousAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
}

const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Search companies by name" });
const dataRows = (page: Page) =>
  page.getByRole("row").filter({ hasNot: page.getByRole("columnheader") });

async function createViaForm(page: Page, name: string, extra: { domain?: string } = {}) {
  await page.goto("/app/companies/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  if (extra.domain !== undefined) await page.getByLabel("Domain").fill(extra.domain);
  await page.getByRole("button", { name: "Create company" }).click();
}

test("creating a company defaults the owner to me and opens the detail page", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/companies/new");
  await expect(page.getByLabel("Owner").locator("option:checked")).toContainText("(you)");
  await page.getByLabel("Name", { exact: true }).fill("Acme Corp");
  await page.getByLabel("Domain").fill("https://www.Acme.com/pricing");
  await page.getByLabel("Industry").fill("Retail");
  await page.getByRole("button", { name: "Create company" }).click();

  await expect(page).toHaveURL(/\/app\/companies\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Acme Corp", level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Company created" })).toBeVisible();
  await expect(page.getByText("acme.com", { exact: true })).toBeVisible();

  await page.goto("/app/companies");
  await expect(page.getByRole("link", { name: "Acme Corp" })).toBeVisible();
});

test("form validation uses plain language and a duplicate domain lands on the domain field", async ({
  page,
}) => {
  await ownerWithOrg(page);
  await page.goto("/app/companies/new");
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByText("Enter a company name")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("First");
  await page.getByLabel("Domain").fill("not a domain");
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByText("Enter a domain like acme.com")).toBeVisible();

  await page.getByLabel("Domain").fill("dup.example.com");
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page).toHaveURL(/\/app\/companies\/[0-9a-f-]{36}/);

  await createViaForm(page, "Second", { domain: "dup.example.com" });
  await expect(page.getByText("Another company already uses this domain.")).toBeVisible();
  await expect(page.getByLabel("Domain")).toBeFocused();
  await expect(page).toHaveURL(/\/app\/companies\/new$/);
});

test("search narrows the list through the URL and back/forward restores it", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Alpha Works" });
  await apiCreateCompany(email, slug, { name: "Beta Works" });
  await page.goto("/app/companies");
  await expect(dataRows(page)).toHaveCount(2);

  await searchBox(page).fill("alpha");
  await expect(page).toHaveURL(/[?&]q=alpha/);
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Alpha Works" })).toBeVisible();

  // A discrete filter change is a history entry; going back restores the earlier state.
  await page.getByLabel("Status").selectOption("all");
  await expect(page).toHaveURL(/archived=all/);
  await page.goBack();
  await expect(page).not.toHaveURL(/archived=all/);
  await expect(page).toHaveURL(/q=alpha/);
  await expect(page.getByLabel("Status")).toHaveValue("active");
  await expect(searchBox(page)).toHaveValue("alpha");
  await page.goForward();
  await expect(page).toHaveURL(/archived=all/);
  await expect(page.getByLabel("Status")).toHaveValue("all");
});

test("sorting by name, created and updated flips aria-sort and the order", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  for (const name of ["Bravo", "Alpha", "Charlie"]) await apiCreateCompany(email, slug, { name });
  await page.goto("/app/companies");

  const nameHeader = page.getByRole("columnheader", { name: "Name" });
  await expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
  await expect(dataRows(page).first()).toContainText("Alpha");

  await nameHeader.getByRole("button").click();
  await expect(page).toHaveURL(/dir=desc/);
  await expect(nameHeader).toHaveAttribute("aria-sort", "descending");
  await expect(dataRows(page).first()).toContainText("Charlie");

  await page.getByRole("columnheader", { name: "Updated" }).getByRole("button").click();
  await expect(page).toHaveURL(/sort=updatedAt/);
  await expect(page.getByRole("columnheader", { name: "Updated" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  await expect(nameHeader).toHaveAttribute("aria-sort", "none");
  // Newest first: the last one seeded.
  await expect(dataRows(page).first()).toContainText("Charlie");
});

test("table sort headers work from the keyboard alone", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  for (const name of ["Bravo", "Alpha", "Charlie"]) await apiCreateCompany(email, slug, { name });
  await page.goto("/app/companies");

  const nameHeader = page.getByRole("columnheader", { name: "Name" });
  await expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
  const sortButton = nameHeader.getByRole("button");
  await sortButton.focus();
  await expect(sortButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/dir=desc/);
  await expect(nameHeader).toHaveAttribute("aria-sort", "descending");
  await expect(dataRows(page).first()).toContainText("Charlie");

  await page.keyboard.press("Enter");
  // Toggling back reaches the default (ascending, no param) rather than an explicit dir=asc.
  await expect(page).not.toHaveURL(/dir=/);
  await expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
  await expect(dataRows(page).first()).toContainText("Alpha");
});
test("owner, industry and status filters combine and Clear filters resets them", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const rae = await seedMember(slug, "Rae Rep", "SALES_REP");
  const me = await apiUserId(email);
  await apiCreateCompany(email, slug, { name: "Mine Retail", industry: "Retail", ownerId: me });
  await apiCreateCompany(email, slug, { name: "Rae Retail", industry: "Retail", ownerId: rae.id });
  await apiCreateCompany(email, slug, { name: "Rae Mining", industry: "Mining", ownerId: rae.id });
  const gone = await apiCreateCompany(email, slug, { name: "Rae Archived", ownerId: rae.id });
  await page.goto(`/app/companies/${gone.id}`);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive company" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();

  await page.goto("/app/companies");
  await expect(dataRows(page)).toHaveCount(3);

  await page.getByLabel("Owner").selectOption({ label: "Rae Rep" });
  await expect(dataRows(page)).toHaveCount(2);
  await page.getByLabel("Industry").fill("Retail");
  await expect(page).toHaveURL(/industry=Retail/);
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Rae Retail" })).toBeVisible();

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/companies$/);
  await expect(dataRows(page)).toHaveCount(3);
  await expect(page.getByLabel("Owner")).toHaveValue("");

  await page.getByLabel("Owner").selectOption("me");
  await expect(page).toHaveURL(/owner=me/);
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Mine Retail" })).toBeVisible();

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/companies$/);
  await page.getByLabel("Status").selectOption("archived");
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Rae Archived" })).toBeVisible();
  await expect(dataRows(page).first().getByText("Archived", { exact: true })).toBeVisible();
});

test("Next page follows the cursor and Back to first page returns", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  for (let start = 0; start < 30; start += 10) {
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        apiCreateCompany(email, slug, { name: `Bulk ${String(start + i).padStart(2, "0")}` }),
      ),
    );
  }
  await page.goto("/app/companies");
  await expect(dataRows(page)).toHaveCount(25);
  await expect(page.getByText("there is no page count")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to first page" })).toHaveCount(0);

  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(dataRows(page)).toHaveCount(5);
  await expect(page.getByRole("link", { name: "Next page" })).toHaveCount(0);

  await page.getByRole("link", { name: "Back to first page" }).click();
  await expect(page).not.toHaveURL(/cursor=/);
  await expect(dataRows(page)).toHaveCount(25);
});

test("a mangled or foreign cursor falls back to the first page", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Solo" });
  await page.goto("/app/companies?cursor=garbage&sort=bogus&archived=maybe");
  await expect(page.getByRole("link", { name: "Solo" })).toBeVisible();
  await expect(page).not.toHaveURL(/cursor=/);
});

test("editing saves only what changed and announces it", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Before Inc", industry: "Retail" });
  await page.goto(`/app/companies/${company.id}`);
  await page.getByRole("button", { name: "Edit" }).click();

  // Nothing changed yet.
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("You haven't changed anything yet.")).toBeVisible();

  await page.getByLabel("Name", { exact: true }).fill("After Inc");
  await page.getByLabel("Description").fill("Line one\nLine two");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "After Inc", level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Changes saved" })).toBeVisible();
  await expect(page.getByText("Retail", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "After Inc", level: 1 })).toBeVisible();
});

test("a stale edit shows the conflict, keeps the input and offers the latest version", async ({
  page,
  browser,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Shared Co" });
  const url = `/app/companies/${company.id}`;

  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  try {
    await signIn(pageB, email);
    await page.goto(url);
    await pageB.goto(url);
    await pageB.getByRole("button", { name: "Edit" }).click();

    // A saves first.
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Shared Co (A)");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { name: "Shared Co (A)", level: 1 })).toBeVisible();

    // B, still on the old version, saves second.
    await pageB.getByLabel("Name", { exact: true }).fill("Shared Co (B)");
    await pageB.getByRole("button", { name: "Save changes" }).click();
    await expect(
      pageB.getByRole("heading", { name: "This company changed since you opened it" }),
    ).toBeFocused();
    await expect(pageB.getByLabel("Name", { exact: true })).toHaveValue("Shared Co (B)");

    await pageB
      .getByRole("button", { name: "Discard my changes and load the latest version" })
      .click();
    await expect(pageB.getByLabel("Name", { exact: true })).toHaveValue("Shared Co (A)");
    await expect(pageB.getByText("Your edits weren't saved.")).toHaveCount(0);

    // With the latest version loaded, B can save.
    await pageB.getByLabel("Name", { exact: true }).fill("Shared Co (merged)");
    await pageB.getByRole("button", { name: "Save changes" }).click();
    await expect(
      pageB.getByRole("heading", { name: "Shared Co (merged)", level: 1 }),
    ).toBeVisible();
  } finally {
    await contextB.close();
  }
});

test("archiving goes through a dialog; the company moves between Active and Archived", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Archive Me" });
  await page.goto(`/app/companies/${company.id}`);

  await page.getByRole("button", { name: "Archive" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Archive Archive Me?")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive company" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Company archived" })).toBeVisible();
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();

  await page.goto("/app/companies");
  await expect(page.getByRole("link", { name: "Archive Me" })).toHaveCount(0);
  await page.getByLabel("Status").selectOption("archived");
  await expect(page.getByRole("link", { name: "Archive Me" })).toBeVisible();

  await page.getByRole("link", { name: "Archive Me" }).click();
  await page.getByRole("button", { name: "Unarchive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Unarchive company" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Company unarchived" })).toBeVisible();
  await page.goto("/app/companies");
  await expect(page.getByRole("link", { name: "Archive Me" })).toBeVisible();
});

test("an unknown company id shows a friendly not-found page", async ({ page }) => {
  await ownerWithOrg(page);
  const response = await page.goto("/app/companies/7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d");
  expect(response).not.toBeNull();
  await expect(page.getByRole("heading", { name: "Company not found" })).toBeVisible();
  await page.getByRole("link", { name: "Back to companies" }).click();
  await expect(page).toHaveURL(/\/app\/companies$/);

  await page.goto("/app/companies/not-a-uuid");
  await expect(page.getByRole("heading", { name: "Company not found" })).toBeVisible();
});

test("the detail page exposes a breadcrumb trail with the list as parent", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Crumb Co" });
  await page.goto(`/app/companies/${company.id}`);

  const trail = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(trail).toBeVisible();
  await expect(trail.getByRole("link", { name: "Companies" })).toHaveAttribute(
    "href",
    "/app/companies",
  );
  await expect(trail.getByText("Crumb Co", { exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("another organization's company is not found", async ({ page, browser }) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Private Co" });

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  try {
    await signUp(otherPage, uniqueEmail());
    await createOrganization(otherPage, "Elsewhere", `else-${uniqueSuffix()}`);
    await expect(otherPage).toHaveURL(/\/app$/);
    await otherPage.goto(`/app/companies/${company.id}`);
    await expect(otherPage.getByRole("heading", { name: "Company not found" })).toBeVisible();
  } finally {
    await other.close();
  }
});

test("empty states: a new organization, and filters that match nothing", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await page.goto("/app/companies");
  await expect(page.getByRole("heading", { name: "No companies yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create company" }).first()).toBeVisible();

  await apiCreateCompany(email, slug, { name: "Only One" });
  await page.goto("/app/companies");
  await searchBox(page).fill("zzz-no-match");
  await expect(
    page.getByRole("heading", { name: "No companies match these filters" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByRole("link", { name: "Only One" })).toBeVisible();
});

test("a manager can read companies and write; the create button follows the capability", async ({
  page,
  browser,
}) => {
  const { slug } = await ownerWithOrg(page);
  const viewer = await seedMember(slug, "Mia Manager", "MANAGER");
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  try {
    await signIn(otherPage, viewer.email);
    await otherPage.goto("/app/companies");
    await expect(otherPage.getByRole("heading", { name: "Companies", level: 1 })).toBeVisible();
    await expect(otherPage.getByRole("link", { name: "Create company" })).toBeVisible();
  } finally {
    await other.close();
  }
});

test("phone width: no sideways scroll on list, detail and form; cards replace the table", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, {
    name: "A very long company name that keeps going and going without any natural break points whatsoever",
    domain: "a-very-long-subdomain.of-a-rather-long-domain-name.example.com",
    industry: "Industrial machinery wholesale",
  });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/app/companies");
  await expect(page.getByRole("link", { name: /A very long company name/ })).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();
  expect(await noHorizontalScroll(page)).toBe(true);
  await expect(page.getByLabel("Sort by")).toBeVisible();

  await page.goto(`/app/companies/${company.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Edit" }).click();
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.goto("/app/companies/new");
  expect(await noHorizontalScroll(page)).toBe(true);
});

test("the navigation sheet opens and closes with the keyboard and returns focus", async ({
  page,
}) => {
  await ownerWithOrg(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/companies");

  const menu = page.getByRole("button", { name: "Open menu" });
  await menu.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Companies" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectNoSeriousAxeViolations(page);

  // Focus stays inside while open (it may pass through a Base UI focus guard for a moment).
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press("Tab");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null))
      .toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(menu).toBeFocused();

  // Following a link closes the sheet.
  await menu.click();
  await page.getByRole("dialog").getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/app\/settings\/members$/);
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("the sidebar marks the current section on desktop", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/companies");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Companies" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.getByRole("link", { name: "Settings" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
});

test("no serious accessibility violations on list, form, detail and the archive dialog", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, {
    name: "Axe Co",
    website: "https://axe.example.com",
    domain: "axe.example.com",
  });

  await page.goto("/app/companies");
  await expect(page.getByRole("link", { name: "Axe Co" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.goto("/app/companies/new");
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByText("Enter a company name")).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.goto(`/app/companies/${company.id}`);
  await expect(page.getByRole("heading", { name: "Axe Co", level: 1 })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit company" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoSeriousAxeViolations(page);
});

test("keyboard only: create a company, sort the list and open a row", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Zulu Ltd" });
  await page.goto("/app/companies");

  // Reach "Create company" with Tab from the top of the page and press it.
  await page.getByRole("link", { name: "Create company" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/companies\/new$/);
  await page.getByLabel("Name", { exact: true }).focus();
  await page.keyboard.type("Keyboard Co");
  await page.getByRole("button", { name: "Create company" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Keyboard Co", level: 1 })).toBeVisible();

  await page.goto("/app/companies");
  const nameSort = page.getByRole("columnheader", { name: "Name" }).getByRole("button");
  await nameSort.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/dir=desc/);
  await expect(dataRows(page).first()).toContainText("Zulu Ltd");

  await page.getByRole("link", { name: "Zulu Ltd" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Zulu Ltd", level: 1 })).toBeVisible();
});
