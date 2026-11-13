import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  apiArchiveTask,
  apiCompleteTask,
  apiCreateCompany,
  apiCreateContact,
  apiCreateDeal,
  apiCreateTask,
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
  const slug = `tk-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Tasks ${slug}`, slug);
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

function isoShift(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

test("tabs filter my, all open, overdue, due-soon and completed tasks", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const rae = await seedMember(slug, "Rae Rep", "SALES_REP");
  await apiCreateTask(email, slug, { title: "Mine overdue", dueAt: isoShift(-86_400_000) });
  await apiCreateTask(email, slug, { title: "Mine soon", dueAt: isoShift(2 * 86_400_000) });
  await apiCreateTask(email, slug, { title: "Mine later", dueAt: isoShift(30 * 86_400_000) });
  await apiCreateTask(email, slug, {
    title: "Rae overdue",
    assignedTo: rae.id,
    dueAt: isoShift(-3600_000),
  });
  const done = await apiCreateTask(email, slug, { title: "Mine done" });
  await apiCompleteTask(email, slug, done);

  await page.goto("/app/tasks");
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "My Tasks", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("link", { name: "Mine overdue" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mine soon" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rae overdue" })).toHaveCount(0);

  await page.getByRole("link", { name: "All Open", exact: true }).click();
  await expect(page).toHaveURL(/tab=open/);
  await expect(page.getByRole("link", { name: "Mine later" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rae overdue" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mine done" })).toHaveCount(0);

  await page.getByRole("link", { name: "Overdue", exact: true }).click();
  await expect(page).toHaveURL(/tab=overdue/);
  await expect(page.getByRole("link", { name: "Mine overdue" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rae overdue" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mine soon" })).toHaveCount(0);

  await page.getByRole("link", { name: "Due Soon", exact: true }).click();
  await expect(page).toHaveURL(/tab=due-soon/);
  await expect(page.getByRole("link", { name: "Mine soon" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mine overdue" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Mine later" })).toHaveCount(0);

  await page.getByRole("link", { name: "Completed", exact: true }).click();
  await expect(page).toHaveURL(/tab=completed/);
  await expect(page.getByRole("link", { name: "Mine done" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mine soon" })).toHaveCount(0);
});

test("creating a task shows it on the detail page and in the list", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/tasks");
  await expect(page.getByRole("heading", { name: "No tasks assigned to you" })).toBeVisible();

  await page.getByRole("link", { name: "Create task" }).first().click();
  await expect(page).toHaveURL(/\/app\/tasks\/new$/);
  await page.getByLabel("Title").fill("Call the new lead");
  await page.getByLabel("Priority").selectOption("HIGH");
  await page.getByLabel("Due date and time").fill("2027-03-15T14:30");
  await page.getByLabel("Description").fill("Ask about the renewal");
  await page.getByRole("button", { name: "Create task" }).click();

  await expect(page).toHaveURL(/\/app\/tasks\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Call the new lead", level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Task created" })).toBeVisible();
  await expect(page.getByText("High")).toBeVisible();
  await expect(page.getByText("Ask about the renewal")).toBeVisible();

  await page.goto("/app/tasks");
  await expect(page.getByRole("link", { name: "Call the new lead" })).toBeVisible();
});

test("the form reports a missing title in plain language", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/tasks/new");
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Enter a title")).toBeVisible();
  await expect(page.getByLabel("Title")).toBeFocused();
});

test("completing is optimistic and announces itself", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateTask(email, slug, { title: "Finish report" });
  await page.goto("/app/tasks");
  const toggle = page.getByRole("button", { name: "Complete Finish report" });
  await expect(toggle).toBeVisible();

  await toggle.click();
  await expect(page.getByRole("button", { name: "Reopen Finish report" })).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Completed Finish report" }),
  ).toBeVisible();
});

test("a stale toggle shows the banner and keeps the row", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const task = await apiCreateTask(email, slug, { title: "Stale toggle" });
  await page.goto("/app/tasks");
  await expect(page.getByRole("button", { name: "Complete Stale toggle" })).toBeVisible();

  // Someone else completes the task behind the list.
  await apiCompleteTask(email, slug, task);

  await page.getByRole("button", { name: "Complete Stale toggle" }).click();
  const banner = page.getByRole("alert").filter({ hasText: "Stale toggle" });
  await expect(banner).toContainText("Stale toggle");
  await expect(banner).toBeFocused();
  // The refresh behind the banner shows the truth: the completed task left the open list.
  await expect(page.getByRole("button", { name: "Reopen Stale toggle" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No tasks assigned to you" })).toBeVisible();

  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeFocused();
});

test("archived filter and the archive/unarchive flow with confirmation", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const task = await apiCreateTask(email, slug, { title: "Archive Me" });
  await apiCreateTask(email, slug, { title: "Stays" });
  const buried = await apiCreateTask(email, slug, { title: "Buried" });
  await apiArchiveTask(email, slug, buried);
  await page.goto(`/app/tasks/${task.id}`);

  await page.getByRole("button", { name: "Archive", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Archive Archive Me?")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive task" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Task archived" })).toBeVisible();
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();

  await page.goto("/app/tasks");
  await expect(page.getByRole("link", { name: "Archive Me" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Stays" })).toBeVisible();
  await page.getByLabel("Archive", { exact: true }).selectOption("archived");
  await expect(page).toHaveURL(/archived=archived/);
  await expect(page.getByRole("link", { name: "Archive Me" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Buried" })).toBeVisible();

  await page.getByRole("link", { name: "Archive Me" }).click();
  await page.getByRole("button", { name: "Unarchive", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Unarchive task" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Task unarchived" })).toBeVisible();
});

test("company and deal pages list their tasks and Add task preselects them", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const acme = await apiCreateCompany(email, slug, { name: "Acme Corp" });
  const empty = await apiCreateCompany(email, slug, { name: "Empty Inc" });
  const alice = await apiCreateContact(email, slug, { firstName: "Alice", companyId: acme.id });
  const renewal = await apiCreateDeal(email, slug, { name: "Acme renewal", companyId: acme.id });
  await apiCreateTask(email, slug, { title: "Acme task", companyId: acme.id });
  await apiCreateTask(email, slug, {
    title: "Renewal task",
    dealId: renewal.id,
    contactId: alice.id,
  });
  await apiCreateTask(email, slug, { title: "Elsewhere task" });

  await page.goto(`/app/companies/${acme.id}`);
  const section = page.getByRole("region", { name: "Tasks" });
  await expect(section.getByRole("link", { name: "Acme task" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Elsewhere task" })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "View all" })).toHaveAttribute(
    "href",
    `/app/tasks?tab=open&companyId=${acme.id}`,
  );
  await section.getByRole("link", { name: "View all" }).click();
  await expect(page.getByRole("link", { name: "All Open", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText("Showing tasks linked to Acme Corp.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Acme task" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Elsewhere task" })).toHaveCount(0);
  await page.goto(`/app/companies/${acme.id}`);
  await page.getByRole("region", { name: "Tasks" }).getByRole("link", { name: "Add task" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/tasks/new\\?companyId=${acme.id}$`));
  await expect(page.getByRole("combobox", { name: "Company" })).toHaveValue("Acme Corp");

  await page.goto(`/app/deals/${renewal.id}`);
  const dealSection = page.getByRole("region", { name: "Tasks" });
  await expect(dealSection.getByRole("link", { name: "Renewal task" })).toBeVisible();
  await expect(dealSection.getByRole("link", { name: "Acme task" })).toHaveCount(0);

  // Completing from the entity page works inline.
  await dealSection.getByRole("button", { name: "Complete Renewal task" }).click();
  await expect(dealSection.getByRole("button", { name: "Reopen Renewal task" })).toBeVisible();

  await page.goto(`/app/companies/${empty.id}`);
  await expect(page.getByText("No open tasks for this company yet.")).toBeVisible();
});

test("a sales rep creates tasks for themselves and cannot toggle a manager's task", async ({
  page,
  browser,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const rae = await seedMember(slug, "Rae Rep", "SALES_REP");
  await apiCreateTask(email, slug, { title: "Rae's task", assignedTo: rae.id });
  await apiCreateTask(email, slug, { title: "Manager task", dueAt: isoShift(-3600_000) });

  const other = await browser.newContext();
  const raePage = await other.newPage();
  try {
    await signIn(raePage, rae.email);
    await raePage.goto("/app/tasks/new");
    await expect(raePage.getByLabel("Assignee")).toBeDisabled();
    await expect(
      raePage.getByText(
        "Your tasks are assigned to you. Only a manager can give a task to someone else.",
      ),
    ).toBeVisible();

    await raePage.getByLabel("Title").fill("Rae's own task");
    await raePage.getByRole("button", { name: "Create task" }).click();
    await expect(raePage.getByRole("heading", { name: "Rae's own task", level: 1 })).toBeVisible();

    // The manager's task is visible (everyone reads all tasks) but has no toggle.
    await raePage.goto("/app/tasks?tab=overdue");
    await expect(raePage.getByRole("link", { name: "Manager task" })).toBeVisible();
    await expect(raePage.getByRole("button", { name: "Complete Manager task" })).toHaveCount(0);
    await expect(raePage.getByRole("button", { name: "Reopen Manager task" })).toHaveCount(0);

    await raePage.goto("/app/tasks?tab=due-soon");
    await expect(raePage.getByRole("link", { name: "Rae's own task" })).toHaveCount(0);
    await raePage.goto("/app/tasks");
    await expect(raePage.getByRole("link", { name: "Rae's own task" })).toBeVisible();
  } finally {
    await other.close();
  }
});

test("editing sends only what changed; a stale save shows the conflict and keeps the input", async ({
  page,
  browser,
}) => {
  const { email, slug } = await ownerWithOrg(page);
  const task = await apiCreateTask(email, slug, { title: "Shared" });
  const url = `/app/tasks/${task.id}`;

  await page.goto(url);
  await page.getByRole("button", { name: "Edit" }).click();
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
    await page.getByLabel("Title").fill("Shared (A)");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { name: "Shared (A)", level: 1 })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Changes saved" })).toBeVisible();

    await pageB.getByLabel("Title").fill("Shared (B)");
    await pageB.getByRole("button", { name: "Save changes" }).click();
    await expect(
      pageB.getByRole("heading", { name: "This task changed since you opened it" }),
    ).toBeVisible();
    await expect(pageB.getByLabel("Title")).toHaveValue("Shared (B)");

    await pageB.getByRole("button", { name: "Load latest version" }).click();
    await expect(pageB.getByLabel("Title")).toHaveValue("Shared (A)");
  } finally {
    await contextB.close();
  }
});

test("an unknown task id shows a friendly not-found page", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/tasks/7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d");
  await expect(page.getByRole("heading", { name: "Task not found" })).toBeVisible();
  await page.getByRole("link", { name: "Back to tasks" }).click();
  await expect(page).toHaveURL(/\/app\/tasks$/);
});

test("the detail page exposes a breadcrumb trail with the list as parent", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const task = await apiCreateTask(email, slug, { title: "Crumb Task" });
  await page.goto(`/app/tasks/${task.id}`);

  const trail = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(trail).toBeVisible();
  await expect(trail.getByRole("link", { name: "Tasks" })).toHaveAttribute("href", "/app/tasks");
  await expect(trail.getByText("Crumb Task", { exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("phone width: no sideways scroll with long titles; toggles stay usable", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  await apiCreateTask(email, slug, {
    title: "Averyveryveryverylongtasktitlewithoutanybreaksatallandthenevenmoretextafterthat",
  });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/app/tasks");
  await expect(page.getByRole("link", { name: /Averyvery/ }).first()).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.goto("/app/tasks/new");
  expect(await noHorizontalScroll(page)).toBe(true);
});

test("no serious accessibility violations on list, form, detail and dialog", async ({ page }) => {
  const { email, slug } = await ownerWithOrg(page);
  const company = await apiCreateCompany(email, slug, { name: "Axe Co" });
  const task = await apiCreateTask(email, slug, { title: "Axe task", companyId: company.id });

  await page.goto("/app/tasks");
  await expect(page.getByRole("link", { name: "Axe task" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.goto("/app/tasks/new");
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Enter a title")).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.goto(`/app/tasks/${task.id}`);
  await expect(page.getByRole("heading", { name: "Axe task", level: 1 })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit task" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Complete Axe task" }).click();
  await expect(page.getByRole("button", { name: "Reopen Axe task" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoSeriousAxeViolations(page);
});

test("keyboard only: create a task and complete it", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/tasks");

  await page.getByRole("link", { name: "Create task" }).first().focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/tasks\/new$/);

  await page.getByLabel("Title").focus();
  await page.keyboard.type("Keyboard task");
  await page.getByRole("button", { name: "Create task" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Keyboard task", level: 1 })).toBeVisible();

  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Tasks" })
    .click();
  await expect(page.getByRole("link", { name: "Keyboard task" })).toBeVisible();
  await page.getByRole("button", { name: "Complete Keyboard task" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Reopen Keyboard task" })).toBeVisible();
});

test("the sidebar marks Tasks as the current section", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/tasks");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Tasks" })).toHaveAttribute("aria-current", "page");
});

test.describe("time zones (D-066)", () => {
  test.use({ timezoneId: "Pacific/Auckland" });

  test("due dates render in UTC on the server, then in the browser's zone, without warnings", async ({
    page,
  }) => {
    const { email, slug } = await ownerWithOrg(page);
    const { id } = await apiCreateTask(email, slug, {
      title: "Zoned task",
      dueAt: "2030-01-15T23:30:00.000Z",
    });
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") {
        problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on("pageerror", (error) => {
      problems.push(`pageerror: ${error.message}`);
    });

    // The HTML as the server produced it: UTC, labelled.
    for (const path of ["/app/tasks?tab=open", `/app/tasks/${id}`]) {
      const html = await (await page.request.get(path)).text();
      expect(html).toContain("15 Jan 2030, 23:30 UTC");
    }

    // Auckland is UTC+13 in January: 12:30 on the 16th.
    await page.goto("/app/tasks?tab=open");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("16 Jan 2030, 12:30", { exact: true })).toBeVisible();
    await page.goto(`/app/tasks/${id}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("16 Jan 2030, 12:30", { exact: true })).toBeVisible();
    expect(problems).toEqual([]);
  });
});
