import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiCreateCompany,
  apiCreateContact,
  apiCreateDeal,
  createOrganization,
  seedMember,
  signIn,
  signUp,
  uniqueEmail,
  uniqueSuffix,
  waitForAnimations,
} from "./helpers";

// CRM-025: the conflict review. Two browser contexts, signed in as two different members, open
// the same record. A saves first; B then gets the review panel instead of an overwrite.

interface Pair {
  email: string;
  slug: string;
  pageB: Page;
  close: () => Promise<void>;
}

/** A signs up as the owner (on `page`); B is a manager of the same organization in its own context. */
async function pairOnOrg(page: Page, browser: Browser): Promise<Pair> {
  const email = uniqueEmail();
  const slug = `cf-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Conflict ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  const manager = await seedMember(slug, "Mia Manager", "MANAGER");
  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  await signIn(pageB, manager.email);
  return {
    email,
    slug,
    pageB,
    close: async () => {
      await contextB.close();
    },
  };
}

const edit = (page: Page) => page.getByRole("button", { name: "Edit", exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save changes" });
const panelHeading = (page: Page, entity: string) =>
  page.getByRole("heading", { name: `This ${entity} changed since you opened it` });
const applyButton = (page: Page) =>
  page.getByRole("button", { name: "Apply my changes to the latest version" });
const discardButton = (page: Page) =>
  page.getByRole("button", { name: "Discard my changes and load the latest version" });
const status = (page: Page, text: string | RegExp) =>
  page.getByRole("status").filter({ hasText: text });
const panel = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "changed since you opened" });

/** Both pages open the edit form on the same deal. */
async function openBoth(page: Page, pageB: Page, url: string) {
  await page.goto(url);
  await pageB.goto(url);
  await edit(page).click();
  await edit(pageB).click();
}

test("phone width: the review panel fits without sideways scrolling and both buttons work", async ({
  page,
  browser,
}) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const deal = await apiCreateDeal(email, slug, { name: "Narrow", value: "100" });
    await openBoth(page, pageB, `/app/deals/${deal.id}`);
    await pageB.setViewportSize({ width: 390, height: 844 });

    await page.getByLabel("Name").fill("Narrow (A)");
    await save(page).click();
    await expect(page.getByRole("heading", { name: "Narrow (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("Value").fill("5");
    await save(pageB).click();
    await expect(panelHeading(pageB, "deal")).toBeFocused();

    const pageFits = await pageB.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(pageFits).toBe(true);
    await expect(applyButton(pageB)).toBeVisible();
    await expect(discardButton(pageB)).toBeVisible();
    // Keyboard alone dismisses the panel: tab from the heading until Discard is focused.
    await panelHeading(pageB, "deal").focus();
    for (let i = 0; i < 8; i += 1) {
      if (await discardButton(pageB).evaluate((el) => el === document.activeElement)) break;
      await pageB.keyboard.press("Tab");
    }
    await expect(discardButton(pageB)).toBeFocused();
    await pageB.keyboard.press("Enter");
    await expect(panelHeading(pageB, "deal")).toHaveCount(0);
  } finally {
    await close();
  }
});

test("a stale save lists what changed, applies on top of the latest version and then saves", async ({
  page,
  browser,
}) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const deal = await apiCreateDeal(email, slug, { name: "Alpha", value: "100" });
    const url = `/app/deals/${deal.id}`;
    await openBoth(page, pageB, url);

    await page.getByLabel("Name").fill("Alpha (A)");
    await save(page).click();
    await expect(page.getByRole("heading", { name: "Alpha (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("Value").fill("2500");
    await save(pageB).click();

    await expect(panelHeading(pageB, "deal")).toBeFocused();
    await expect(pageB.getByText("Nothing has been saved yet.")).toBeVisible();
    const review = panel(pageB);
    await expect(review).toContainText('Changed by someone else: now "Alpha (A)"');
    await expect(review).toContainText("Your change: $2,500.00");
    // Names and formatted money, never raw ids.
    await expect(review).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/);

    await applyButton(pageB).click();
    await expect(status(pageB, "Your changes are on top of the latest version")).toBeVisible();
    await expect(panelHeading(pageB, "deal")).toHaveCount(0);
    await expect(pageB.getByLabel("Name")).toHaveValue("Alpha (A)");
    await expect(pageB.getByLabel("Value")).toHaveValue("2500.00");

    // Applying saved nothing: the deal still has A's name and the old value.
    await pageB.reload();
    await expect(pageB.getByRole("heading", { name: "Alpha (A)", level: 1 })).toBeVisible();
    await expect(pageB.getByText("$100.00", { exact: true })).toBeVisible();
    await edit(pageB).click();
    await pageB.getByLabel("Value").fill("2500");
    await save(pageB).click();
    await expect(pageB.getByText("$2,500.00", { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Alpha (A)", level: 1 })).toBeVisible();
    await expect(page.getByText("$2,500.00", { exact: true })).toBeVisible();
  } finally {
    await close();
  }
});

test("Apply keeps my edits and saves them after the review, and a reload shows both changes", async ({
  page,
  browser,
}) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const deal = await apiCreateDeal(email, slug, { name: "Beta", value: "100" });
    await openBoth(page, pageB, `/app/deals/${deal.id}`);

    await page.getByLabel("Name").fill("Beta (A)");
    await save(page).click();
    await expect(page.getByRole("heading", { name: "Beta (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("Value").fill("900");
    await save(pageB).click();
    await expect(panelHeading(pageB, "deal")).toBeFocused();
    // The whole sequence on one form: apply, then save straight away.
    await applyButton(pageB).click();
    await save(pageB).click();
    await expect(pageB.getByRole("status").filter({ hasText: "Changes saved" })).toBeVisible();

    await pageB.reload();
    await expect(pageB.getByRole("heading", { name: "Beta (A)", level: 1 })).toBeVisible();
    await expect(pageB.getByText("$900.00", { exact: true })).toBeVisible();
  } finally {
    await close();
  }
});

test("when both changed the same field the panel shows both values and Apply keeps mine", async ({
  page,
  browser,
}) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const deal = await apiCreateDeal(email, slug, { name: "Gamma" });
    await openBoth(page, pageB, `/app/deals/${deal.id}`);

    await page.getByLabel("Name").fill("Gamma (A)");
    await save(page).click();
    await expect(page.getByRole("heading", { name: "Gamma (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("Name").fill("Gamma (B)");
    await save(pageB).click();
    await expect(panelHeading(pageB, "deal")).toBeFocused();
    await expect(panel(pageB)).toContainText(
      'Also changed by someone else: theirs "Gamma (A)", yours "Gamma (B)"',
    );
    await expect(panel(pageB).getByText("Both changed")).toBeVisible();

    await applyButton(pageB).click();
    await expect(pageB.getByLabel("Name")).toHaveValue("Gamma (B)");
    await save(pageB).click();
    await expect(pageB.getByRole("heading", { name: "Gamma (B)", level: 1 })).toBeVisible();
    await pageB.reload();
    await expect(pageB.getByRole("heading", { name: "Gamma (B)", level: 1 })).toBeVisible();
  } finally {
    await close();
  }
});

test("Discard loads the latest version and says so", async ({ page, browser }) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const deal = await apiCreateDeal(email, slug, { name: "Delta", value: "100" });
    await openBoth(page, pageB, `/app/deals/${deal.id}`);

    await page.getByLabel("Name").fill("Delta (A)");
    await save(page).click();
    await expect(page.getByRole("heading", { name: "Delta (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("Value").fill("777");
    await save(pageB).click();
    await expect(panelHeading(pageB, "deal")).toBeFocused();
    await discardButton(pageB).click();
    await expect(status(pageB, "Loaded the latest version")).toBeVisible();
    await expect(pageB.getByLabel("Name")).toHaveValue("Delta (A)");
    await expect(pageB.getByLabel("Value")).toHaveValue("100.00");
    await expect(panelHeading(pageB, "deal")).toHaveCount(0);
  } finally {
    await close();
  }
});

test("a move by someone else bumps the version: the review says only the version moved", async ({
  page,
  browser,
}) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const deal = await apiCreateDeal(email, slug, { name: "Epsilon" });
    const url = `/app/deals/${deal.id}`;
    await pageB.goto(url);
    await edit(pageB).click();

    // A moves the deal on the board.
    await page.goto("/app/deals/board");
    await page.getByRole("button", { name: "Move Epsilon" }).click();
    await page.getByRole("menuitem", { name: "Qualified" }).click();
    await expect(
      page.getByRole("region", { name: /^Qualified/ }).getByRole("link", { name: "Epsilon" }),
    ).toBeVisible();

    await pageB.getByLabel("Name").fill("Epsilon (B)");
    await save(pageB).click();
    await expect(panelHeading(pageB, "deal")).toBeFocused();
    await expect(panel(pageB)).toContainText("none of the fields you can edit here changed");
    await expect(panel(pageB)).toContainText('Your change: "Epsilon (B)"');

    await applyButton(pageB).click();
    await save(pageB).click();
    await expect(pageB.getByRole("heading", { name: "Epsilon (B)", level: 1 })).toBeVisible();
    await pageB.reload();
    await expect(pageB.getByRole("heading", { name: "Epsilon (B)", level: 1 })).toBeVisible();
    await expect(pageB.getByText("Qualified").first()).toBeVisible();
  } finally {
    await close();
  }
});

test("a stage move from the deal page works, and a stale one explains and refreshes", async ({
  page,
  browser,
}) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const deal = await apiCreateDeal(email, slug, { name: "Zeta" });
    const url = `/app/deals/${deal.id}`;
    await page.goto(url);
    await pageB.goto(url);

    await page.getByRole("button", { name: "Move stage" }).click();
    await page.getByRole("menuitem", { name: "Qualified" }).click();
    await expect(status(page, "Moved to Qualified")).toBeVisible();
    await expect(page.getByText("Qualified").first()).toBeVisible();

    // B still holds the pre-move version.
    await pageB.getByRole("button", { name: "Move stage" }).click();
    await pageB.getByRole("menuitem", { name: "Proposal" }).click();
    await expect(
      pageB.getByRole("alert").filter({
        hasText: "This deal changed since you opened it. The page now shows the latest",
      }),
    ).toBeVisible();
    await expect(pageB.getByText("Qualified").first()).toBeVisible();

    // With the fresh version the move goes through.
    await pageB.getByRole("button", { name: "Move stage" }).click();
    await pageB.getByRole("menuitem", { name: "Proposal" }).click();
    await expect(status(pageB, "Moved to Proposal")).toBeVisible();
  } finally {
    await close();
  }
});

test("the same review works for a company", async ({ page, browser }) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const company = await apiCreateCompany(email, slug, { name: "Acme", phone: "111" });
    await openBoth(page, pageB, `/app/companies/${company.id}`);

    await page.getByLabel("Name", { exact: true }).fill("Acme (A)");
    await save(page).click();
    await expect(page.getByRole("heading", { name: "Acme (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("Phone").fill("222");
    await save(pageB).click();
    await expect(panelHeading(pageB, "company")).toBeFocused();
    await expect(panel(pageB)).toContainText('Changed by someone else: now "Acme (A)"');
    await expect(panel(pageB)).toContainText('Your change: "222"');
    await applyButton(pageB).click();
    await expect(pageB.getByLabel("Name", { exact: true })).toHaveValue("Acme (A)");
    await save(pageB).click();
    await pageB.reload();
    await expect(pageB.getByRole("heading", { name: "Acme (A)", level: 1 })).toBeVisible();
    await expect(pageB.getByText("222").first()).toBeVisible();
  } finally {
    await close();
  }
});

test("the same review works for a contact", async ({ page, browser }) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const contact = await apiCreateContact(email, slug, {
      firstName: "Ada",
      jobTitle: "Engineer",
    });
    await openBoth(page, pageB, `/app/contacts/${contact.id}`);

    await page.getByLabel("First name").fill("Ada (A)");
    await save(page).click();
    await expect(page.getByRole("heading", { name: "Ada (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("Job title").fill("Director");
    await save(pageB).click();
    await expect(panelHeading(pageB, "contact")).toBeFocused();
    await expect(panel(pageB)).toContainText('Changed by someone else: now "Ada (A)"');
    await expect(panel(pageB)).toContainText('Your change: "Director"');
    await applyButton(pageB).click();
    await save(pageB).click();
    await pageB.reload();
    await expect(pageB.getByRole("heading", { name: "Ada (A)", level: 1 })).toBeVisible();
    await expect(pageB.getByText("Director").first()).toBeVisible();
  } finally {
    await close();
  }
});

test("the review panel has no serious axe violations and both buttons work by keyboard", async ({
  page,
  browser,
}) => {
  const { email, slug, pageB, close } = await pairOnOrg(page, browser);
  try {
    const deal = await apiCreateDeal(email, slug, { name: "Eta", value: "100" });
    await openBoth(page, pageB, `/app/deals/${deal.id}`);
    await page.getByLabel("Name").fill("Eta (A)");
    await save(page).click();
    await expect(page.getByRole("heading", { name: "Eta (A)", level: 1 })).toBeVisible();

    await pageB.getByLabel("Value").fill("5");
    await save(pageB).click();
    await expect(panelHeading(pageB, "deal")).toBeFocused();

    await waitForAnimations(pageB);
    const results = await new AxeBuilder({ page: pageB }).analyze();
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
      [],
    );

    await pageB.keyboard.press("Tab");
    await expect(applyButton(pageB)).toBeFocused();
    await pageB.keyboard.press("Tab");
    await expect(discardButton(pageB)).toBeFocused();
    await pageB.keyboard.press("Shift+Tab");
    await pageB.keyboard.press("Enter");
    await expect(panelHeading(pageB, "deal")).toHaveCount(0);
    await expect(pageB.getByLabel("Value")).toHaveValue("5.00");
  } finally {
    await close();
  }
});
