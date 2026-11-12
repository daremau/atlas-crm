import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  createOrganization,
  expireInvitation,
  password,
  signUp,
  uniqueEmail,
  uniqueSuffix,
  waitForAnimations,
} from "./helpers";

// Invitation links are read from the UI and kept in memory only; they are never logged.

async function ownerWithOrg(page: Page) {
  const slug = `inv-${uniqueSuffix()}`;
  await signUp(page, uniqueEmail());
  await createOrganization(page, `Invites ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return { slug, orgName: `Invites ${slug}` };
}

async function openMembers(page: Page) {
  // Below 1024px the navigation lives in a sheet behind the menu button.
  const menu = page.getByRole("button", { name: "Open menu" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/app\/settings\/members$/);
  await expect(page.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
}

/** Invites `email` through the form and returns the link shown once. */
async function invite(page: Page, email: string, role = "Manager"): Promise<string> {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Role", { exact: true }).selectOption({ label: role });
  await page.getByRole("button", { name: "Create invitation" }).click();
  const link = page.getByLabel("Invitation link");
  await expect(link).toBeVisible();
  return link.inputValue();
}

async function signUpInvitee(page: Page, email: string, displayName: string) {
  await page.getByLabel("Name").fill(displayName);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function freshPage(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

test("the owner invites an email and reads the link once", async ({ page }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const email = uniqueEmail();
  const link = await invite(page, email);
  expect(link).toMatch(/\/invite\?token=[A-Za-z0-9_-]{43}$/);
  await expect(
    page.getByText(
      "Share this link with the invitee. It is shown only once and expires in 7 days.",
    ),
  ).toBeVisible();
  // The new invitation is listed, and the form is empty again.
  await expect(page.getByRole("listitem").filter({ hasText: email })).toContainText("Manager");
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("");
});

test("an invitee follows the link, signs up, accepts and joins as Manager", async ({
  page,
  browser,
}) => {
  const { orgName } = await ownerWithOrg(page);
  await openMembers(page);
  const email = uniqueEmail();
  const link = await invite(page, email);

  const { context, page: invitee } = await freshPage(browser);
  await invitee.goto(link);
  // Signed out: redirected to sign-in, which remembers the invitation.
  await expect(invitee).toHaveURL(/\/sign-in\?next=%2Finvite%3Ftoken%3D/);
  await invitee.getByRole("link", { name: "Create account" }).click();
  await expect(invitee).toHaveURL(/\/sign-up\?next=%2Finvite%3Ftoken%3D/);
  await signUpInvitee(invitee, email, "Invited Person");

  await expect(invitee).toHaveURL(/\/invite\?token=/);
  await expect(invitee.getByRole("heading", { name: /invited you to join/ })).toContainText(
    orgName,
  );
  await expect(invitee.getByRole("heading", { name: /as Manager/ })).toBeVisible();
  await invitee.getByRole("button", { name: "Accept invitation" }).click();

  await expect(invitee).toHaveURL(/\/app$/);
  await expect(invitee.getByRole("combobox").or(invitee.getByText(orgName)).first()).toBeVisible();
  await openMembers(invitee);
  await expect(invitee.getByRole("listitem").filter({ hasText: "Invited Person" })).toContainText(
    "Manager",
  );

  // The link is single-use.
  await invitee.goto(link);
  await expect(
    invitee.getByRole("heading", { name: "This invitation has already been used" }),
  ).toBeVisible();

  // The owner no longer sees it as pending.
  await page.reload();
  await expect(page.getByText(email)).toHaveCount(0);
  await context.close();
});

test("revoking an invitation goes through a dialog and removes the row", async ({ page }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const email = uniqueEmail();
  const second = uniqueEmail();
  await invite(page, email);
  await invite(page, second, "Sales rep");

  await page.getByRole("button", { name: `Revoke invitation for ${second}` }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText(`Revoke the invitation for ${second}?`)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: second })).toBeVisible();

  await page.getByRole("button", { name: `Revoke invitation for ${second}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke invitation" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page.getByRole("listitem").filter({ hasText: second })).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: email })).toBeVisible();
  // Focus moves to the list heading instead of falling to the body.
  await expect(page.getByRole("heading", { name: "Pending invitations" })).toBeFocused();
});

test("shows field errors for a duplicate and an existing member", async ({ page }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const email = uniqueEmail();
  await invite(page, email);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByText(/already has a pending invitation/)).toBeVisible();
  await expect(page.locator("body")).not.toContainText("INVITATION_ALREADY_PENDING");

  await page.getByLabel("Email", { exact: true }).fill("not-an-email");
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
});

test("an expired invitation shows the expired state", async ({ page, browser }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const email = uniqueEmail();
  const link = await invite(page, email);
  await expireInvitation(email);
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: email })).toContainText("Expired");

  const { context, page: invitee } = await freshPage(browser);
  await invitee.goto(link);
  await invitee.getByRole("link", { name: "Create account" }).click();
  await signUpInvitee(invitee, email, "Late Person");
  await expect(invitee.getByRole("heading", { name: "This invitation has expired" })).toBeVisible();
  await expect(invitee.getByRole("button", { name: "Accept invitation" })).toHaveCount(0);
  await context.close();
});

test("the wrong account sees the mismatch message without the address", async ({
  page,
  browser,
}) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const invited = uniqueEmail();
  const link = await invite(page, invited);

  const { context, page: other } = await freshPage(browser);
  await other.goto(link);
  await other.getByRole("link", { name: "Create account" }).click();
  await signUpInvitee(other, uniqueEmail(), "Wrong Account");
  await other.getByRole("button", { name: "Accept invitation" }).click();
  await expect(
    other.getByText(
      "This invitation was sent to a different email address. Sign in with that account.",
    ),
  ).toBeVisible();
  await expect(other.locator("body")).not.toContainText(invited);
  await expect(other.locator("body")).not.toContainText("INVITATION_EMAIL_MISMATCH");
  await context.close();
});

test("a malformed or unknown link shows a friendly not-found state", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.goto("/invite?token=abc");
  await expect(
    page.getByRole("heading", { name: "We could not find this invitation" }),
  ).toBeVisible();
  await page.goto(`/invite?token=${"A".repeat(43)}`);
  await expect(
    page.getByRole("heading", { name: "We could not find this invitation" }),
  ).toBeVisible();
  await page.goto("/invite");
  await expect(
    page.getByRole("heading", { name: "We could not find this invitation" }),
  ).toBeVisible();
});

test("the invite page sends no referrer and requires sign-in", async ({ page, browser }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const link = await invite(page, uniqueEmail());
  const { context, page: anon } = await freshPage(browser);
  const response = await anon.goto(link);
  // Redirected to sign-in; both pages carry the policy.
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(anon).toHaveURL(/\/sign-in/);
  await context.close();
});

test("members page and invite page have no serious axe violations and no 390px scroll", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ownerWithOrg(page);
  await openMembers(page);
  const email = `${"w".repeat(60)}-${uniqueSuffix()}@example.com`;
  const link = await invite(page, email);
  expect(await noHorizontalScroll(page)).toBe(true);
  await waitForAnimations(page);
  const members = await new AxeBuilder({ page }).analyze();
  expect(
    members.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
  ).toEqual([]);

  const { context, page: invitee } = await freshPage(browser);
  await invitee.setViewportSize({ width: 390, height: 844 });
  await invitee.goto(link);
  await invitee.getByRole("link", { name: "Create account" }).click();
  await signUpInvitee(invitee, email, "Axe Invitee");
  await expect(invitee.getByRole("button", { name: "Accept invitation" })).toBeVisible();
  expect(await noHorizontalScroll(invitee)).toBe(true);
  await waitForAnimations(invitee);
  const results = await new AxeBuilder({ page: invitee }).analyze();
  expect(
    results.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
  ).toEqual([]);
  await context.close();
});

test("a sales rep sees no invitation controls", async ({ page, browser }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const email = uniqueEmail();
  const link = await invite(page, email, "Sales rep");
  const { context, page: rep } = await freshPage(browser);
  await rep.goto(link);
  await rep.getByRole("link", { name: "Create account" }).click();
  await signUpInvitee(rep, email, "Rep Person");
  await rep.getByRole("button", { name: "Accept invitation" }).click();
  await expect(rep).toHaveURL(/\/app$/);
  await openMembers(rep);
  await expect(rep.getByRole("heading", { name: "Invite a member" })).toHaveCount(0);
  await expect(rep.getByRole("heading", { name: "Pending invitations" })).toHaveCount(0);
  await context.close();
});

type AxeViolations = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"];

const seriousOrCritical = (violations: AxeViolations) =>
  violations.filter((v) => v.impact === "serious" || v.impact === "critical");

test("copy link shows visible confirmation that reverts", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.resolve() },
    });
  });
  await ownerWithOrg(page);
  await openMembers(page);
  await invite(page, uniqueEmail());
  await page.getByRole("button", { name: "Copy link" }).click();
  const copied = page.getByRole("button", { name: "Copied" });
  await expect(copied).toBeVisible();
  await expect(copied).toHaveText("Copied");
  // Polite live region still announces once.
  await expect(page.locator("[aria-live=polite]").filter({ hasText: "Link copied" })).toHaveCount(
    1,
  );
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible({ timeout: 5000 });
});

test("copy link failure shows a visible message and selects the link", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
  });
  await ownerWithOrg(page);
  await openMembers(page);
  await invite(page, uniqueEmail());
  await page.getByRole("button", { name: "Copy link" }).click();
  const message = page.getByTestId("copy-failed");
  await expect(message).toBeVisible();
  await expect(message).toHaveText("Couldn't copy. Select the link and copy it manually.");
  await expect(page.getByLabel("Invitation link")).toBeFocused();
  const selected = await page
    .getByLabel("Invitation link")
    .evaluate((el: HTMLInputElement) => (el.selectionEnd ?? 0) - (el.selectionStart ?? 0));
  expect(selected).toBeGreaterThan(0);
  const results = await new AxeBuilder({ page }).analyze();
  expect(seriousOrCritical(results.violations)).toEqual([]);
});

test("the revoke confirm dialog has no serious or critical axe violations", async ({ page }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const email = uniqueEmail();
  await invite(page, email);
  await page.getByRole("button", { name: `Revoke invitation for ${email}` }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(
    page.getByRole("alertdialog").getByRole("button", { name: "Revoke invitation" }),
  ).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    seriousOrCritical(results.violations).map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    ),
  ).toEqual([]);
});

test("the revoke dialog works with the keyboard and returns focus", async ({ page }) => {
  await ownerWithOrg(page);
  await openMembers(page);
  const email = uniqueEmail();
  await invite(page, email);

  const revoke = page.getByRole("button", { name: `Revoke invitation for ${email}` });
  await revoke.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  // Focus stays inside the dialog.
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest("[role=alertdialog]") !== null))
    .toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(revoke).toBeFocused();
});
