import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiArchiveContact,
  apiCreateCompany,
  apiCreateContact,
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
  const slug = `ct-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Contacts ${slug}`, slug);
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

const searchBox = (page: Page) =>
  page.getByRole("searchbox", { name: "Search contacts by name or email" });
const dataRows = (page: Page) =>
  page.getByRole("row").filter({ hasNot: page.getByRole("columnheader") });
const companyBox = (page: Page) => page.getByRole("combobox", { name: "Company" });

/** Types into the company combobox and waits until the popup lists results. */
async function openCompanies(page: Page, text = "") {
  const box = companyBox(page);
  await box.click();
  if (text !== "") await box.fill(text);
  await expect(page.getByRole("listbox")).toBeVisible();
}

test("creating a contact linked to a company through the combobox, by keyboard selection", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Acme Corp" });
  await apiCreateCompany(email, slug, { name: "Acme Labs" });
  await apiCreateCompany(email, slug, { name: "Globex" });

  await page.goto("/app/contacts/new");
  await expect(page.getByLabel("Owner").locator("option:checked")).toContainText("(you)");
  await page.getByLabel("First name").fill("Rae");
  await page.getByLabel("Last name").fill("Rep");
  await page.getByLabel("Email").fill("Rae.Rep@Example.com");
  await page.getByLabel("Job title").fill("Buyer");

  await openCompanies(page, "acme");
  // Typing narrows the results to the two matches.
  await expect(page.getByRole("option")).toHaveCount(2);
  await expect(page.getByRole("option", { name: "Globex" })).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(companyBox(page)).toHaveValue("Acme Labs");

  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page).toHaveURL(/\/app\/contacts\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Rae Rep", level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Contact created" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Acme Labs" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rae.Rep@Example.com" })).toHaveAttribute(
    "href",
    "mailto:Rae.Rep@Example.com",
  );
});

test("the company page lists its contacts; Add contact preselects the company", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const acme = await apiCreateCompany(email, slug, { name: "Acme Corp" });
  const empty = await apiCreateCompany(email, slug, { name: "Empty Inc" });
  await apiCreateContact(email, slug, {
    firstName: "Zed",
    lastName: "Zane",
    jobTitle: "CTO",
    email: "zed@acme.example",
    companyId: acme.id,
  });
  await apiCreateContact(email, slug, { firstName: "Ann", companyId: acme.id });
  await apiCreateContact(email, slug, { firstName: "Elsewhere" });

  await page.goto(`/app/companies/${acme.id}`);
  const section = page.getByRole("region", { name: "Contacts" });
  await expect(section.getByRole("link", { name: "Ann", exact: true })).toBeVisible();
  await expect(section.getByRole("link", { name: "Zed Zane" })).toBeVisible();
  await expect(section.getByText("CTO")).toBeVisible();
  await expect(section.getByRole("link", { name: "zed@acme.example" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Elsewhere" })).toHaveCount(0);
  // Sorted by name.
  expect(await section.getByRole("listitem").allInnerTexts()).toHaveLength(2);
  await expect(section.getByRole("listitem").first()).toContainText("Ann");

  await expect(section.getByRole("link", { name: "View all" })).toHaveAttribute(
    "href",
    `/app/contacts?companyId=${acme.id}`,
  );
  await section.getByRole("link", { name: "Add contact" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/contacts/new\\?companyId=${acme.id}$`));
  await expect(companyBox(page)).toHaveValue("Acme Corp");
  await page.getByLabel("First name").fill("Preselected");
  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page.getByRole("link", { name: "Acme Corp" })).toBeVisible();

  await page.goto(`/app/companies/${acme.id}`);
  await expect(
    page.getByRole("region", { name: "Contacts" }).getByRole("link", { name: "Preselected" }),
  ).toBeVisible();

  await page.goto(`/app/companies/${empty.id}`);
  await expect(page.getByText("No contacts at this company yet.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Contacts" }).getByRole("link", { name: "View all" }),
  ).toHaveCount(0);

  // An unreadable ?companyId= preselects nothing instead of failing.
  await page.goto("/app/contacts/new?companyId=not-a-uuid");
  await expect(companyBox(page)).toHaveValue("");
});

test("form validation uses plain language; a duplicate email in other casing lands on the email field", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateContact(email, slug, { firstName: "First", email: "dup@example.com" });

  await page.goto("/app/contacts/new");
  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page.getByText("Enter a first or last name")).toBeVisible();
  await page.getByLabel("First name").fill("Second");
  await page.getByLabel("Email").fill("not an email");
  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();

  await page.getByLabel("Email").fill("DUP@Example.com");
  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page.getByText("A contact with this email already exists")).toBeVisible();
  await expect(page.getByLabel("Email")).toBeFocused();
  await expect(page).toHaveURL(/\/app\/contacts\/new$/);
});

test("search, owner, company and status filters combine and Clear filters resets them", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const rae = await seedMember(slug, "Rae Rep", "SALES_REP");
  const me = await apiUserId(email);
  const acme = await apiCreateCompany(email, slug, { name: "Acme Corp" });
  const globex = await apiCreateCompany(email, slug, { name: "Globex" });
  await apiCreateContact(email, slug, {
    firstName: "Mine",
    lastName: "Acme",
    email: "mine@acme.example",
    companyId: acme.id,
    ownerId: me,
  });
  await apiCreateContact(email, slug, {
    firstName: "Rae",
    lastName: "Acme",
    companyId: acme.id,
    ownerId: rae.id,
  });
  await apiCreateContact(email, slug, {
    firstName: "Rae",
    lastName: "Globex",
    companyId: globex.id,
    ownerId: rae.id,
  });
  const gone = await apiCreateContact(email, slug, { firstName: "Gone", ownerId: rae.id });
  await apiArchiveContact(email, slug, gone);

  await page.goto("/app/contacts");
  await expect(dataRows(page)).toHaveCount(3);

  // Search matches the name and the email.
  await searchBox(page).fill("mine@acme");
  await expect(page).toHaveURL(/[?&]q=mine%40acme/);
  await expect(dataRows(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(dataRows(page)).toHaveCount(3);

  await page.getByLabel("Owner").selectOption({ label: "Rae Rep" });
  await expect(dataRows(page)).toHaveCount(2);

  // The company filter is the same combobox, in filter mode.
  await openCompanies(page, "acme");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`companyId=${acme.id}`));
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Rae Acme" })).toBeVisible();
  await expect(companyBox(page)).toHaveValue("Acme Corp");

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/contacts$/);
  await expect(dataRows(page)).toHaveCount(3);
  await expect(page.getByLabel("Owner")).toHaveValue("");
  await expect(companyBox(page)).toHaveValue("");

  // The "Any company" option clears the company filter again.
  await openCompanies(page);
  await page.getByRole("option", { name: "Globex" }).click();
  await expect(dataRows(page)).toHaveCount(1);
  await openCompanies(page);
  await page.getByRole("option", { name: "Any company" }).click();
  await expect(page).not.toHaveURL(/companyId=/);
  await expect(dataRows(page)).toHaveCount(3);

  await page.getByLabel("Owner").selectOption("me");
  await expect(page).toHaveURL(/owner=me/);
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Mine Acme" })).toBeVisible();

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/contacts$/);
  await page.getByLabel("Status").selectOption("archived");
  await expect(page).toHaveURL(/archived=archived/);
  await expect(page.getByRole("link", { name: "Gone" })).toBeVisible();
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first().getByText("Archived", { exact: true })).toBeVisible();
});

test("a contact whose company is archived shows an Archived badge on the company", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Old Co" });
  await apiCreateContact(email, slug, { firstName: "Linked", companyId: company.id });
  await page.goto(`/app/companies/${company.id}`);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive company" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Company archived" })).toBeVisible();

  await page.goto("/app/contacts");
  await expect(dataRows(page).first().getByText("Archived", { exact: true })).toBeVisible();
  await expect(dataRows(page).first().getByRole("link", { name: "Old Co" })).toBeVisible();
});

test("sorting flips aria-sort and the order; Next page follows the cursor", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  for (let start = 0; start < 30; start += 10) {
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        apiCreateContact(email, slug, {
          firstName: "Bulk",
          lastName: String(start + i).padStart(2, "0"),
        }),
      ),
    );
  }
  await page.goto("/app/contacts");
  await expect(dataRows(page)).toHaveCount(25);
  await expect(page.getByText("there is no page count")).toBeVisible();

  const nameHeader = page.getByRole("columnheader", { name: "Name" });
  await expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
  await expect(dataRows(page).first()).toContainText("Bulk 00");
  await nameHeader.getByRole("button").click();
  await expect(page).toHaveURL(/dir=desc/);
  await expect(nameHeader).toHaveAttribute("aria-sort", "descending");
  await expect(dataRows(page).first()).toContainText("Bulk 29");

  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(dataRows(page)).toHaveCount(5);
  await expect(page.getByRole("link", { name: "Next page" })).toHaveCount(0);
  await page.getByRole("link", { name: "Back to first page" }).click();
  await expect(page).not.toHaveURL(/cursor=/);
  await expect(dataRows(page)).toHaveCount(25);

  await page.getByRole("columnheader", { name: "Created" }).getByRole("button").click();
  await expect(page).toHaveURL(/sort=createdAt/);
  await expect(page.getByRole("columnheader", { name: "Created" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  await page.getByRole("columnheader", { name: "Updated" }).getByRole("button").click();
  await expect(page).toHaveURL(/sort=updatedAt/);
});

test("a mangled cursor or filter value falls back to the first page", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateContact(email, slug, { firstName: "Solo" });
  await page.goto("/app/contacts?cursor=garbage&sort=bogus&archived=maybe&companyId=nope");
  await expect(page.getByRole("link", { name: "Solo" })).toBeVisible();
  await expect(page).not.toHaveURL(/cursor=/);
});

test("editing saves only what changed, clears a company and announces it", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Before Co" });
  const contact = await apiCreateContact(email, slug, {
    firstName: "Before",
    jobTitle: "Buyer",
    phone: "+1 555 123-4567",
    companyId: company.id,
  });
  await page.goto(`/app/contacts/${contact.id}`);
  await expect(page.getByRole("link", { name: "+1 555 123-4567" })).toHaveAttribute(
    "href",
    "tel:+15551234567",
  );
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(companyBox(page)).toHaveValue("Before Co");

  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("You haven't changed anything yet.")).toBeVisible();

  await page.getByLabel("First name").fill("After");
  await page.getByRole("button", { name: "Clear company" }).click();
  await expect(companyBox(page)).toHaveValue("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "After", level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Changes saved" })).toBeVisible();
  await expect(page.getByText("Buyer", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "After", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Before Co" })).toHaveCount(0);
});

test("a phone number with other characters stays plain text, not a link", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const contact = await apiCreateContact(email, slug, {
    firstName: "Odd",
    phone: "555-1234 ext. 9",
  });
  await page.goto(`/app/contacts/${contact.id}`);
  await expect(page.getByText("555-1234 ext. 9")).toBeVisible();
  await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
});

test("a stale edit shows the conflict, keeps the input and offers the latest version", async ({
  page,
  browser,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const contact = await apiCreateContact(email, slug, { firstName: "Shared" });
  const url = `/app/contacts/${contact.id}`;

  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  try {
    await signIn(pageB, email);
    await page.goto(url);
    await pageB.goto(url);
    await pageB.getByRole("button", { name: "Edit" }).click();

    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("First name").fill("Shared (A)");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { name: "Shared (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("First name").fill("Shared (B)");
    await pageB.getByRole("button", { name: "Save changes" }).click();
    await expect(
      pageB.getByRole("heading", { name: "This contact changed since you opened it" }),
    ).toBeFocused();
    await expect(pageB.getByLabel("First name")).toHaveValue("Shared (B)");

    await pageB
      .getByRole("button", { name: "Discard my changes and load the latest version" })
      .click();
    await expect(pageB.getByLabel("First name")).toHaveValue("Shared (A)");
    await expect(pageB.getByText("Your edits weren't saved.")).toHaveCount(0);

    await pageB.getByLabel("First name").fill("Shared (merged)");
    await pageB.getByRole("button", { name: "Save changes" }).click();
    await expect(pageB.getByRole("heading", { name: "Shared (merged)", level: 1 })).toBeVisible();
  } finally {
    await contextB.close();
  }
});

test("archiving goes through a dialog; unarchiving into an email clash explains why", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const contact = await apiCreateContact(email, slug, {
    firstName: "Archive",
    lastName: "Me",
    email: "same@example.com",
  });
  await page.goto(`/app/contacts/${contact.id}`);

  await page.getByRole("button", { name: "Archive" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Archive Archive Me?")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive contact" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Contact archived" })).toBeVisible();
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();

  await page.goto("/app/contacts");
  await expect(page.getByRole("link", { name: "Archive Me" })).toHaveCount(0);
  await page.getByLabel("Status").selectOption("archived");
  await expect(page.getByRole("link", { name: "Archive Me" })).toBeVisible();

  // A new active contact takes the email while the first one is archived.
  await apiCreateContact(email, slug, { firstName: "Taker", email: "SAME@example.com" });
  await page.getByRole("link", { name: "Archive Me" }).click();
  await page.getByRole("button", { name: "Unarchive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Unarchive contact" }).click();
  await expect(
    page.getByText(
      "Another active contact already uses this email. Change this contact's email before restoring it.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("alertdialog")).toBeHidden();

  // Fix the email, then restore.
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("textbox", { name: "Email" }).fill("different@example.com");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Changes saved" })).toBeVisible();
  await page.getByRole("button", { name: "Unarchive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Unarchive contact" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Contact unarchived" })).toBeVisible();
});

test("an unknown contact id and another organization's contact show a friendly not-found page", async ({
  page,
  browser,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const contact = await apiCreateContact(email, slug, { firstName: "Private" });

  await page.goto("/app/contacts/7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d");
  await expect(page.getByRole("heading", { name: "Contact not found" })).toBeVisible();
  await page.getByRole("link", { name: "Back to contacts" }).click();
  await expect(page).toHaveURL(/\/app\/contacts$/);
  await page.goto("/app/contacts/not-a-uuid");
  await expect(page.getByRole("heading", { name: "Contact not found" })).toBeVisible();

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  try {
    await signUp(otherPage, uniqueEmail());
    await createOrganization(otherPage, "Elsewhere", `else-${uniqueSuffix()}`);
    await expect(otherPage).toHaveURL(/\/app$/);
    await otherPage.goto(`/app/contacts/${contact.id}`);
    await expect(otherPage.getByRole("heading", { name: "Contact not found" })).toBeVisible();
  } finally {
    await other.close();
  }
});

test("the detail page exposes a breadcrumb trail with the list as parent", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const contact = await apiCreateContact(email, slug, { firstName: "Crumb", lastName: "Person" });
  await page.goto(`/app/contacts/${contact.id}`);

  const trail = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(trail).toBeVisible();
  await expect(trail.getByRole("link", { name: "Contacts" })).toHaveAttribute(
    "href",
    "/app/contacts",
  );
  await expect(trail.getByText("Crumb Person", { exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("empty states: a new organization, and filters that match nothing", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await page.goto("/app/contacts");
  await expect(page.getByRole("heading", { name: "No contacts yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create contact" }).first()).toBeVisible();

  await apiCreateContact(email, slug, { firstName: "Only One" });
  await page.goto("/app/contacts");
  await searchBox(page).fill("zzz-no-match");
  await expect(
    page.getByRole("heading", { name: "No contacts match these filters" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByRole("link", { name: "Only One" })).toBeVisible();
});

test("the combobox shows searching, empty and error states and recovers", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Acme Corp" });
  await page.goto("/app/contacts/new");

  // Loading: hold the request back for a moment.
  await page.route("**/app/api/organizations/*/companies/search*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  await companyBox(page).click();
  await companyBox(page).fill("acme");
  await expect(page.getByText("Searching…")).toBeVisible();
  await expect(page.getByRole("option", { name: "Acme Corp" })).toBeVisible();
  await expect(page.getByText("Searching…")).toBeHidden();
  await page.unroute("**/app/api/organizations/*/companies/search*");

  // Empty.
  await companyBox(page).fill("zzzz-no-match");
  await expect(page.getByText("No companies match.")).toBeVisible();

  // Error, then recovery through "Try again".
  await page.route("**/app/api/organizations/*/companies/search*", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "INTERNAL_ERROR" } }),
    }),
  );
  // A new search text, so the answer is not served from the query cache.
  await companyBox(page).fill("acme co");
  await expect(page.getByText("We could not search companies. Please try again.")).toBeVisible();
  await page.unroute("**/app/api/organizations/*/companies/search*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("option", { name: "Acme Corp" })).toBeVisible();
});

test("the company search route handler is read-only, uncached and validates its input", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Route Co", domain: "route.example.com" });
  await page.goto("/app/contacts/new");
  const [request] = await Promise.all([
    page.waitForRequest(/\/companies\/search/),
    openCompanies(page, "route"),
  ]);
  const base = request.url().split("/companies/search")[0] ?? "";

  const ok = await page.request.get(`${base}/companies/search?q=route`);
  expect(ok.status()).toBe(200);
  expect(ok.headers()["cache-control"]).toBe("private, no-store");
  const body = (await ok.json()) as { items: Record<string, unknown>[] };
  expect(body.items).toHaveLength(1);
  expect(Object.keys(body.items[0] ?? {}).sort()).toEqual(["archived", "id", "name"]);

  const tooLong = await page.request.get(`${base}/companies/search?q=${"x".repeat(101)}`);
  expect(tooLong.status()).toBe(400);
  expect(await tooLong.json()).toEqual({ error: { code: "VALIDATION_FAILED" } });

  const post = await page.request.post(`${base}/companies/search`, { data: {} });
  expect(post.status()).toBe(405);

  const badOrg = await page.request.get("/app/api/organizations/not-a-uuid/companies/search");
  expect(badOrg.status()).toBe(400);

  // Signed out: a 401 status, not a sign-in page.
  const anonymous = await page.context().browser()?.newContext();
  try {
    const res = await anonymous?.request.get(
      `http://localhost:${process.env["WEB_PORT"] ?? "3000"}${new URL(request.url()).pathname}`,
    );
    expect(res?.status()).toBe(401);
  } finally {
    await anonymous?.close();
  }
});

test("a manager can create contacts; the create button follows the capability", async ({
  page,
  browser,
}) => {
  const { slug } = await ownerWithOrg(page);
  const manager = await seedMember(slug, "Mia Manager", "MANAGER");
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  try {
    await signIn(otherPage, manager.email);
    await otherPage.goto("/app/contacts");
    await expect(otherPage.getByRole("heading", { name: "Contacts", level: 1 })).toBeVisible();
    await expect(otherPage.getByRole("link", { name: "Create contact" })).toBeVisible();
  } finally {
    await other.close();
  }
});

test("phone width: no sideways scroll on list, detail, form and the open combobox", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, {
    name: "A very long company name that keeps going and going without any natural break points whatsoever",
  });
  const contact = await apiCreateContact(email, slug, {
    firstName: "Averyveryveryverylongfirstnamewithoutanybreaks",
    lastName: "Anotherveryveryverylonglastnamewithoutanybreaks",
    email: "a-very-long-address.with-many-parts@a-rather-long-domain-name.example.com",
    jobTitle: "Head of industrial machinery wholesale partnerships",
    companyId: company.id,
  });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/app/contacts");
  await expect(page.getByRole("link", { name: /Averyvery/ })).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();
  expect(await noHorizontalScroll(page)).toBe(true);
  await expect(page.getByLabel("Sort by")).toBeVisible();

  await page.goto(`/app/contacts/${contact.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Edit" }).click();
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.goto("/app/contacts/new");
  expect(await noHorizontalScroll(page)).toBe(true);
  await openCompanies(page);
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

test("no serious accessibility violations on list, form (combobox open), detail and dialogs", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Axe Co" });
  const contact = await apiCreateContact(email, slug, {
    firstName: "Axe",
    lastName: "Contact",
    email: "axe@example.com",
    phone: "555 0100",
    companyId: company.id,
  });

  await page.goto("/app/contacts");
  await expect(page.getByRole("link", { name: "Axe Contact" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  // The company filter, open.
  await openCompanies(page);
  await expect(page.getByRole("option", { name: "Axe Co" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.keyboard.press("Escape");

  await page.goto("/app/contacts/new");
  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page.getByText("Enter a first or last name")).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await openCompanies(page);
  await expect(page.getByRole("option", { name: "Axe Co" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.keyboard.press("Escape");

  await page.goto(`/app/contacts/${contact.id}`);
  await expect(page.getByRole("heading", { name: "Axe Contact", level: 1 })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit contact" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.keyboard.press("Escape");

  await page.goto(`/app/companies/${company.id}`);
  await expect(page.getByRole("region", { name: "Contacts" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
});

test("keyboard only: create a contact with a company, then reach it from the list", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateCompany(email, slug, { name: "Keyboard Co" });
  await page.goto("/app/contacts");

  await page.getByRole("link", { name: "Create contact" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/contacts\/new$/);

  await page.getByLabel("First name").focus();
  await page.keyboard.type("Kay");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Board");
  await page.keyboard.press("Tab");
  await page.keyboard.type("kay@example.com");
  await page.keyboard.press("Tab"); // phone
  await page.keyboard.press("Tab"); // job title
  await page.keyboard.press("Tab"); // company
  await expect(companyBox(page)).toBeFocused();
  await page.keyboard.type("keyb");
  await expect(page.getByRole("option", { name: "Keyboard Co" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(companyBox(page)).toHaveValue("Keyboard Co");

  await page.getByRole("button", { name: "Create contact" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Kay Board", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Keyboard Co" })).toBeVisible();

  await page.goto("/app/contacts");
  await page.getByRole("link", { name: "Kay Board" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Kay Board", level: 1 })).toBeVisible();
});

test("the sidebar marks Contacts as the current section", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/contacts");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Contacts" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Companies" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
});
