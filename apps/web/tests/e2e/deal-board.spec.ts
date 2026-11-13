import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiArchiveDeal,
  apiCreateDeal,
  apiDefaultPipeline,
  apiMoveDeal,
  apiUserId,
  createOrganization,
  seedMember,
  signIn,
  signUp,
  uniqueEmail,
  uniqueSuffix,
  waitForAnimations,
} from "./helpers";
import type { ApiPipeline } from "./helpers";

interface Setup {
  email: string;
  slug: string;
  pipeline: ApiPipeline;
  stage: (name: string) => string;
}

/** Signs up an owner with a fresh organization; lands on /app. */
async function ownerWithOrg(page: Page): Promise<Setup> {
  const email = uniqueEmail();
  const slug = `bd-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Board ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  const pipeline = await apiDefaultPipeline(email, slug);
  const stage = (name: string) => {
    const found = pipeline.stages.find((candidate) => candidate.name === name);
    if (found === undefined) throw new Error(`no stage ${name}`);
    return found.id;
  };
  return { email, slug, pipeline, stage };
}

const column = (page: Page, name: string): Locator =>
  page.getByRole("region", { name: new RegExp(`^${name}`) });
const handle = (page: Page, deal: string): Locator =>
  page.getByRole("button", { name: `Drag ${deal}` });
const menuButton = (page: Page, deal: string): Locator =>
  page.getByRole("button", { name: `Move ${deal}` });

// The framework's route announcer is also an alert, so match on the board's message only.
const alert = (page: Page) => page.getByRole("alert").filter({ hasText: /\S/ });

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

/** Lifts a card with the mouse and drops it on the column, in small steps like a real drag. */
async function dragTo(page: Page, deal: string, target: Locator) {
  const from = await handle(page, deal).boundingBox();
  const to = await target.boundingBox();
  if (from === null || to === null) throw new Error("nothing to drag");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 12 });
  await page.mouse.up();
}

test("an owner sees the default pipeline's six columns with deals in the right ones", async ({
  page,
}) => {
  const { email, slug, stage } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Fresh lead" });
  await apiCreateDeal(email, slug, { name: "Big proposal", stageId: stage("Proposal") });
  await apiCreateDeal(email, slug, { name: "Closed win", stageId: stage("Won") });

  await page.goto("/app/deals/board");
  await expect(page).toHaveTitle(/Pipeline board/);
  for (const name of ["Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"]) {
    await expect(column(page, name)).toBeVisible();
  }
  await expect(column(page, "Lead").getByRole("link", { name: "Fresh lead" })).toBeVisible();
  await expect(column(page, "Proposal").getByRole("link", { name: "Big proposal" })).toBeVisible();
  await expect(column(page, "Won").getByRole("link", { name: "Closed win" })).toBeVisible();
  await expect(column(page, "Qualified").getByText("No deals")).toBeVisible();

  // The List | Board switch marks the current view and links across.
  await expect(page.getByRole("link", { name: "Board", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("link", { name: "List", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/deals$/);
  await expect(page.getByRole("link", { name: "List", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("link", { name: "Board", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/deals\/board$/);
});

test("an empty pipeline offers to create the first deal", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/deals/board");
  await expect(page.getByRole("heading", { name: "No deals in this pipeline yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create deal" })).toBeVisible();
});

test("dragging a card with the mouse moves it at once and the move survives a reload", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Drag me" });
  await page.goto("/app/deals/board");
  await expect(column(page, "Lead").getByRole("link", { name: "Drag me" })).toBeVisible();

  await dragTo(page, "Drag me", column(page, "Qualified"));
  await expect(column(page, "Qualified").getByRole("link", { name: "Drag me" })).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Moved Drag me to Qualified" }),
  ).toBeAttached();

  await page.reload();
  await expect(column(page, "Qualified").getByRole("link", { name: "Drag me" })).toBeVisible();
  await expect(column(page, "Lead").getByRole("link", { name: "Drag me" })).toHaveCount(0);

  await page.goto(`/app/deals/${deal.id}`);
  await expect(page.getByText("Qualified", { exact: true })).toBeVisible();
});

test("tablet width: the Move to menu moves a card to another column", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Tablet deal" });
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/app/deals/board");
  await expect(column(page, "Lead").getByRole("link", { name: "Tablet deal" })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);

  // The columns scroll inside their container while the menu stays operable.
  await menuButton(page, "Tablet deal").click();
  await page.getByRole("menuitem", { name: "Proposal" }).click();
  await expect(column(page, "Proposal").getByRole("link", { name: "Tablet deal" })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
});

test("the Move to menu works from the keyboard, announces the move and keeps focus", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Menu deal" });
  await page.goto("/app/deals/board");

  await menuButton(page, "Menu deal").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Lead" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Proposal" }).focus();
  await page.keyboard.press("Enter");

  await expect(column(page, "Proposal").getByRole("link", { name: "Menu deal" })).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Moved Menu deal to Proposal" }),
  ).toBeAttached();
  await expect(menuButton(page, "Menu deal")).toBeFocused();
});

test("a card can be lifted, moved and dropped with the keyboard alone", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Key deal" });
  await page.goto("/app/deals/board");

  await handle(page, "Key deal").focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("Key deal is over Lead.")).toBeAttached();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Key deal is over Qualified.")).toBeAttached();
  await expectNoSeriousAxeViolations(page);
  await page.keyboard.press("Space");

  await expect(column(page, "Qualified").getByRole("link", { name: "Key deal" })).toBeVisible();
  await page.reload();
  await expect(column(page, "Qualified").getByRole("link", { name: "Key deal" })).toBeVisible();
});

test("a stale card reverts with a conflict message and then shows the latest stage", async ({
  page,
}) => {
  const { email, slug, stage } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Contested" });
  await page.goto("/app/deals/board");
  await expect(column(page, "Lead").getByRole("link", { name: "Contested" })).toBeVisible();

  // Someone else moves it behind the board's back.
  await apiMoveDeal(email, slug, deal, stage("Proposal"));

  await menuButton(page, "Contested").click();
  await page.getByRole("menuitem", { name: "Qualified" }).click();
  await expect(alert(page)).toContainText("changed by someone else");
  await expect(alert(page)).toContainText("Contested");
  // Focus moves to the banner (not <body>) so keyboard and screen-reader users land on it.
  await expect(alert(page)).toBeFocused();
  await expect(column(page, "Proposal").getByRole("link", { name: "Contested" })).toBeVisible();
  await expect(column(page, "Qualified").getByRole("link", { name: "Contested" })).toHaveCount(0);
  await expect(column(page, "Lead").getByRole("link", { name: "Contested" })).toHaveCount(0);

  // With the fresh version the next move goes through.
  await menuButton(page, "Contested").click();
  await page.getByRole("menuitem", { name: "Negotiation" }).click();
  await expect(column(page, "Negotiation").getByRole("link", { name: "Contested" })).toBeVisible();
  await expect(alert(page)).toHaveCount(0);
});

test("a rep moves their own cards but has no controls on a manager's card", async ({
  page,
  browser,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const rae = await seedMember(slug, "Rae Rep", "SALES_REP");
  await apiCreateDeal(email, slug, { name: "Rae's deal", ownerId: rae.id });
  await apiCreateDeal(email, slug, { name: "Manager deal" });

  const other = await browser.newContext();
  const raePage = await other.newPage();
  try {
    await signIn(raePage, rae.email);
    await raePage.goto("/app/deals/board");
    await expect(raePage.getByRole("link", { name: "Manager deal" })).toBeVisible();
    await expect(handle(raePage, "Manager deal")).toHaveCount(0);
    await expect(menuButton(raePage, "Manager deal")).toHaveCount(0);
    await expect(handle(raePage, "Rae's deal")).toBeVisible();

    await menuButton(raePage, "Rae's deal").click();
    await raePage.getByRole("menuitem", { name: "Qualified" }).click();
    await expect(
      column(raePage, "Qualified").getByRole("link", { name: "Rae's deal" }),
    ).toBeVisible();
    await raePage.reload();
    await expect(
      column(raePage, "Qualified").getByRole("link", { name: "Rae's deal" }),
    ).toBeVisible();
  } finally {
    await other.close();
  }
});

test("moving a deal to Won puts it in Won and the detail page shows the closed date", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Closer" });
  await page.goto("/app/deals/board");
  await menuButton(page, "Closer").click();
  await page.getByRole("menuitem", { name: "Won" }).click();
  await expect(column(page, "Won").getByRole("link", { name: "Closer" })).toBeVisible();

  await page.goto(`/app/deals/${deal.id}`);
  await expect(page.getByText(/^Won\b.*\d/).first()).toBeVisible();
});

test("owner and search filters narrow the columns, and Clear filters resets them", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const rae = await seedMember(slug, "Rae Rep", "SALES_REP");
  const me = await apiUserId(email);
  await apiCreateDeal(email, slug, { name: "Mine alpha", ownerId: me });
  await apiCreateDeal(email, slug, { name: "Raes beta", ownerId: rae.id });

  await page.goto("/app/deals/board?owner=me");
  await expect(page.getByRole("link", { name: "Mine alpha" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Raes beta" })).toHaveCount(0);

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("link", { name: "Raes beta" })).toBeVisible();

  await page.getByRole("searchbox", { name: "Search deals by name" }).fill("beta");
  await expect(page).toHaveURL(/q=beta/);
  await expect(page.getByRole("link", { name: "Raes beta" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mine alpha" })).toHaveCount(0);

  await page.goto("/app/deals/board?q=nothing-matches");
  await expect(page.getByRole("heading", { name: "No deals match these filters" })).toBeVisible();

  // Bad values fall back to the defaults instead of failing.
  await page.goto("/app/deals/board?pipelineId=nope&owner=nobody");
  await expect(page.getByRole("link", { name: "Mine alpha" })).toBeVisible();
});

test("a column with more than 50 deals shows 50+ and a View all link", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  for (let index = 0; index < 51; index += 1) {
    await apiCreateDeal(email, slug, { name: `Bulk ${String(index).padStart(2, "0")}` });
  }
  await page.goto("/app/deals/board");
  await expect(column(page, "Lead").getByText("50+", { exact: true })).toBeVisible();
  const viewAll = column(page, "Lead").getByRole("link", { name: /View all/ });
  await expect(viewAll).toBeVisible();
  await expect(viewAll).toHaveAttribute("href", /\/app\/deals\?.*stageId=/);
  await expect(column(page, "Lead").getByRole("listitem")).toHaveCount(50);
  await expect(column(page, "Qualified").getByRole("link", { name: /View all/ })).toHaveCount(0);
});

for (const width of [390, 768, 1440]) {
  test(`the board never scrolls the page sideways at ${String(width)}px`, async ({ page }) => {
    const { email, slug } = await ownerWithOrg(page);
    await apiCreateDeal(email, slug, {
      name: "A deal with a rather long name that has to wrap inside its card",
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/app/deals/board");
    await expect(page.getByRole("link", { name: /A deal with a rather long name/ })).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);

    // The columns scroll inside their own container, and the controls are big enough to hit.
    const box = await handle(
      page,
      "A deal with a rather long name that has to wrap inside its card",
    ).boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
}

test("the board and its open Move to menu have no serious accessibility violations", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateDeal(email, slug, { name: "Axe deal" });
  await page.goto("/app/deals/board");
  await expect(page.getByRole("link", { name: "Axe deal" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await menuButton(page, "Axe deal").click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expectNoSeriousAxeViolations(page);
});

test("the error banner is dismissed by keyboard and focus returns to the card's Move button", async ({
  page,
}) => {
  const { email, slug, stage } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Dismissible" });
  await page.goto("/app/deals/board");
  await expect(column(page, "Lead").getByRole("link", { name: "Dismissible" })).toBeVisible();
  await apiMoveDeal(email, slug, deal, stage("Proposal"));

  await menuButton(page, "Dismissible").click();
  await page.getByRole("menuitem", { name: "Qualified" }).click();
  await expect(alert(page)).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Dismiss", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(alert(page)).toHaveCount(0);
  await expect(menuButton(page, "Dismissible")).toBeFocused();
});

test("when the failed card is gone from the board, dismissing returns focus to the heading", async ({
  page,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const deal = await apiCreateDeal(email, slug, { name: "Vanishing" });
  await apiCreateDeal(email, slug, { name: "Stays" });
  await page.goto("/app/deals/board");
  await expect(column(page, "Lead").getByRole("link", { name: "Vanishing" })).toBeVisible();
  await apiArchiveDeal(email, slug, deal);

  await menuButton(page, "Vanishing").click();
  await page.getByRole("menuitem", { name: "Qualified" }).click();
  await expect(alert(page)).toContainText("archived");
  await expect(alert(page)).toBeFocused();
  await expect(page.getByRole("link", { name: "Vanishing" })).toHaveCount(0);

  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Deals", level: 1 })).toBeFocused();
});
