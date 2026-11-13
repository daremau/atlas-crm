import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { adminFindOrganizationId, getAdminClient } from "@atlas/testing";
import {
  createOrganization,
  signUp,
  uniqueEmail,
  uniqueSuffix,
  waitForAnimations,
} from "./helpers";

const CSV = [
  "first_name,last_name,email,phone,job_title,company_name",
  "Ada,Lovelace,ada.lovelace@example.com,+1 (555) 010-0100,Engineer,Analytical Engines",
  "Grace,Hopper,grace.hopper@example.com,,Admiral,US Navy",
  "Alan,Turing,alan.turing@example.com,,,Bletchley Park",
].join("\n");

const REJECT_CSV = [
  "first_name,last_name,email",
  "Ada,Lovelace,ada.reject@example.com",
  ",,no-name@example.com",
  "Bad,Email,not-an-email",
].join("\n");

async function ownerWithOrg(page: Page): Promise<string> {
  const email = uniqueEmail();
  const slug = `imp-${uniqueSuffix()}`;
  await signUp(page, email);
  await createOrganization(page, `Imports ${slug}`, slug);
  await expect(page).toHaveURL(/\/app$/);
  return slug;
}

function importIdFromUrl(page: Page): string {
  const segments = new URL(page.url()).pathname.split("/");
  const id = segments.at(-1) ?? "";
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  return id;
}

/**
 * The e2e stack starts the web app and the API, not the worker (the worker is covered by its own
 * integration suite). These tests drive the UI states by completing the job through the service
 * role after the real upload — the same row the polling component reads.
 */
async function completeImport(
  importId: string,
  counts: { total: number; successful: number; failed: number },
  options: { rejectPath?: string; error?: string } = {},
): Promise<void> {
  const { error } = await getAdminClient()
    .from("import_jobs")
    .update({
      status: options.error === undefined ? "COMPLETED" : "FAILED",
      total_rows: counts.total,
      processed_rows: counts.total,
      successful_rows: counts.successful,
      failed_rows: counts.failed,
      reject_path: options.rejectPath ?? null,
      error: options.error ?? null,
      completed_at: new Date().toISOString(),
    })
    .eq("id", importId);
  expect(error).toBeNull();
}

async function expectNoSeriousAxeViolations(page: Page): Promise<void> {
  await waitForAnimations(page);
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("upload a CSV, watch it complete, and see it in the list", async ({ page }) => {
  await ownerWithOrg(page);
  const problems: string[] = [];
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });

  await page.goto("/app/imports");
  await expect(page.getByRole("heading", { name: "Imports", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No imports yet" })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.getByRole("link", { name: "New import" }).click();
  await expect(page).toHaveURL(/\/app\/imports\/new$/);
  await expectNoSeriousAxeViolations(page);

  const fileInput = page.getByLabel("CSV file");
  await fileInput.focus();
  await expect(fileInput).toBeFocused();
  await fileInput.setInputFiles({
    name: "contacts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CSV, "utf8"),
  });
  await page.getByRole("button", { name: "Start import" }).click();

  await expect(page).toHaveURL(/\/app\/imports\/[0-9a-f-]+\?notice=created$/);
  await expect(page.getByText("Import started. You can leave this page")).toBeVisible();
  await completeImport(importIdFromUrl(page), { total: 3, successful: 3, failed: 0 });
  await expect(page.getByText("Completed", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("3 processed · 3 imported · 0 rejected")).toBeVisible();
  await expect(page.getByText("No rows were rejected.")).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.getByRole("link", { name: "Back to imports" }).click();
  await expect(page).toHaveURL(/\/app\/imports$/);
  await expect(page.getByRole("link", { name: "contacts.csv" })).toBeVisible();
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();

  expect(problems).toEqual([]);
});

test("an unknown import id shows a friendly not-found page", async ({ page }) => {
  await ownerWithOrg(page);
  await page.goto("/app/imports/7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d");
  await expect(page.getByRole("heading", { name: "Import not found" })).toBeVisible();
  await page.getByRole("link", { name: "Back to imports" }).click();
  await expect(page).toHaveURL(/\/app\/imports$/);

  await page.goto("/app/imports/not-a-uuid");
  await expect(page.getByRole("heading", { name: "Import not found" })).toBeVisible();
});

test("validation is immediate and a rejected row produces a downloadable report", async ({
  page,
}) => {
  const slug = await ownerWithOrg(page);
  await page.goto("/app/imports/new");

  await page.getByLabel("CSV file").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a csv", "utf8"),
  });
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByText("Upload a .csv file.")).toBeVisible();
  await expect(page).toHaveURL(/\/app\/imports\/new$/);

  await page.getByLabel("CSV file").setInputFiles({
    name: "rejects.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(REJECT_CSV, "utf8"),
  });
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page).toHaveURL(/\/app\/imports\/[0-9a-f-]+/);
  const importId = importIdFromUrl(page);
  const orgId = await adminFindOrganizationId(slug);
  const job = await getAdminClient()
    .from("import_jobs")
    .select("storage_path")
    .eq("id", importId)
    .single();
  const rejectPath = `${orgId}/imports/${importId}/rejected-rows.csv`;
  const upload = await getAdminClient()
    .storage.from("crm-imports")
    .upload(rejectPath, "row,reason\n3,Enter a valid email address\n4,duplicate email\n", {
      contentType: "text/csv",
      upsert: true,
    });
  expect(upload.error).toBeNull();
  expect(job.data?.storage_path).toBe(`${orgId}/imports/${importId}/source.csv`);
  await completeImport(importId, { total: 3, successful: 1, failed: 2 }, { rejectPath });
  await expect(page.getByText("Completed", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("3 processed · 1 imported · 2 rejected")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download rejected rows (CSV)" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("rejected-rows.csv");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/imports");
  await expect(page.getByRole("heading", { name: "Imports", level: 1 })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await expectNoSeriousAxeViolations(page);
});
