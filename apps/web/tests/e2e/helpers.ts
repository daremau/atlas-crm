import {
  adminAddMember,
  adminCreateUser,
  adminFindOrganizationId,
  createAnonClient,
  trackTestUser,
} from "@atlas/testing";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

export const password = "correct-horse-battery";

export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function uniqueEmail(): string {
  return `e2e-${uniqueSuffix()}@example.com`;
}

/** Signs up through the UI; a user without organizations lands on /onboarding. */
export async function signUp(page: Page, email: string): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("E2E User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
}

/** Fills and submits the onboarding form; ends on /app showing the new organization. */
export async function createOrganization(page: Page, name: string, slug?: string): Promise<void> {
  await page.getByLabel("Organization name").fill(name);
  if (slug !== undefined) await page.getByLabel("URL name").fill(slug);
  await page.getByRole("button", { name: "Create organization" }).click();
}

export interface SeededUser {
  id: string;
  email: string;
  password: string;
}

/** Creates a confirmed user and adds them to the organization with this slug. */
export async function seedMember(
  orgSlug: string,
  displayName: string,
  role: "OWNER" | "ADMIN" | "MANAGER" | "SALES_REP",
): Promise<SeededUser> {
  const email = uniqueEmail();
  const created = await adminCreateUser({ email, password, displayName });
  trackTestUser(created.id);
  await adminAddMember(await adminFindOrganizationId(orgSlug), created.id, role);
  return { id: created.id, email, password };
}

/** Signs in through the UI; lands on /app. */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

export { adminExpireInvitation as expireInvitation } from "@atlas/testing";

const API_URL = `http://localhost:${process.env["API_PORT"] ?? "4000"}`;

interface ApiSession {
  accessToken: string;
  userId: string;
}

const sessions = new Map<string, ApiSession>();

/** Signs the user in against local Auth (not through the UI) to call the API as them. */
async function apiSession(email: string): Promise<ApiSession> {
  const cached = sessions.get(email);
  if (cached !== undefined) return cached;
  const { data, error } = await createAnonClient().auth.signInWithPassword({ email, password });
  if (error !== null) throw new Error(`API sign-in failed: ${error.message}`);
  const session = { accessToken: data.session.access_token, userId: data.user.id };
  sessions.set(email, session);
  return session;
}

export interface ApiCompany {
  id: string;
  version: number;
}

/**
 * Creates a company through the API as `email` (an existing member of `orgSlug`). Seeding goes
 * through the API, never a UI loop, so tests stay fast and the UI under test is not the setup.
 */
export async function apiCreateCompany(
  email: string,
  orgSlug: string,
  body: { name: string } & Record<string, unknown>,
): Promise<ApiCompany> {
  const [session, orgId] = await Promise.all([apiSession(email), adminFindOrganizationId(orgSlug)]);
  const res = await fetch(`${API_URL}/api/v1/organizations/${orgId}/companies`, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`seeding company failed: ${String(res.status)}`);
  return (await res.json()) as ApiCompany;
}

export interface ApiContact {
  id: string;
  version: number;
}

async function apiRequest(
  email: string,
  orgSlug: string,
  path: string,
  body: Record<string, unknown>,
  method: "POST" | "PATCH" = "POST",
): Promise<unknown> {
  const [session, orgId] = await Promise.all([apiSession(email), adminFindOrganizationId(orgSlug)]);
  const res = await fetch(`${API_URL}/api/v1/organizations/${orgId}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`seeding ${path} failed: ${String(res.status)}`);
  return res.json();
}

/** Creates a contact through the API as `email` (an existing member of `orgSlug`). */
export async function apiCreateContact(
  email: string,
  orgSlug: string,
  body: Record<string, unknown>,
): Promise<ApiContact> {
  return (await apiRequest(email, orgSlug, "contacts", body)) as ApiContact;
}

/** Archives a contact through the API (setup for the unarchive-clash test). */
export async function apiArchiveContact(
  email: string,
  orgSlug: string,
  contact: ApiContact,
): Promise<void> {
  await apiRequest(email, orgSlug, `contacts/${contact.id}/archive`, {
    expectedVersion: contact.version,
  });
}

export interface ApiDeal {
  id: string;
  version: number;
}

export interface ApiPipeline {
  id: string;
  stages: { id: string; name: string; type: "OPEN" | "WON" | "LOST" }[];
}

/** The organization's default pipeline with its stages. */
export async function apiDefaultPipeline(email: string, orgSlug: string): Promise<ApiPipeline> {
  const [session, orgId] = await Promise.all([apiSession(email), adminFindOrganizationId(orgSlug)]);
  const res = await fetch(`${API_URL}/api/v1/organizations/${orgId}/pipelines`, {
    headers: { Authorization: `Bearer ${session.accessToken}` },
  });
  if (!res.ok) throw new Error(`reading pipelines failed: ${String(res.status)}`);
  const page = (await res.json()) as { items: (ApiPipeline & { isDefault: boolean })[] };
  const found = page.items.find((pipeline) => pipeline.isDefault);
  if (found === undefined) throw new Error("no default pipeline");
  return found;
}

/** Creates a deal through the API as `email` (a member of `orgSlug`). */
export async function apiCreateDeal(
  email: string,
  orgSlug: string,
  body: { name: string } & Record<string, unknown>,
): Promise<ApiDeal> {
  return (await apiRequest(email, orgSlug, "deals", body)) as ApiDeal;
}

/** Updates a deal through the API (setup for ownership-change tests). */
export async function apiUpdateDeal(
  email: string,
  orgSlug: string,
  deal: ApiDeal,
  changes: Record<string, unknown>,
): Promise<ApiDeal> {
  return (await apiRequest(
    email,
    orgSlug,
    `deals/${deal.id}`,
    { expectedVersion: deal.version, ...changes },
    "PATCH",
  )) as ApiDeal;
}

/** Moves a deal through the API (setup for the board's out-of-band conflict test). */
export async function apiMoveDeal(
  email: string,
  orgSlug: string,
  deal: ApiDeal,
  stageId: string,
): Promise<ApiDeal> {
  return (await apiRequest(email, orgSlug, `deals/${deal.id}/move`, {
    stageId,
    expectedVersion: deal.version,
  })) as ApiDeal;
}

/** Archives a deal through the API (setup for the board's "card vanished" focus test). */
export async function apiArchiveDeal(email: string, orgSlug: string, deal: ApiDeal): Promise<void> {
  await apiRequest(email, orgSlug, `deals/${deal.id}/archive`, { expectedVersion: deal.version });
}

export interface ApiTask {
  id: string;
  version: number;
}

/** Creates a task through the API as `email` (a member of `orgSlug`). */
export async function apiCreateTask(
  email: string,
  orgSlug: string,
  body: { title: string } & Record<string, unknown>,
): Promise<ApiTask> {
  return (await apiRequest(email, orgSlug, "tasks", body)) as ApiTask;
}

/** Updates a task through the API (setup for ownership-change tests). */
export async function apiUpdateTask(
  email: string,
  orgSlug: string,
  task: ApiTask,
  changes: Record<string, unknown>,
): Promise<ApiTask> {
  return (await apiRequest(
    email,
    orgSlug,
    `tasks/${task.id}`,
    {
      expectedVersion: task.version,
      ...changes,
    },
    "PATCH",
  )) as ApiTask;
}

/** Completes a task through the API (setup for out-of-band conflict tests). */
export async function apiCompleteTask(
  email: string,
  orgSlug: string,
  task: ApiTask,
): Promise<ApiTask> {
  return (await apiRequest(email, orgSlug, `tasks/${task.id}/complete`, {
    expectedVersion: task.version,
  })) as ApiTask;
}

/** Archives a task through the API (setup for archive-filter tests). */
export async function apiArchiveTask(email: string, orgSlug: string, task: ApiTask): Promise<void> {
  await apiRequest(email, orgSlug, `tasks/${task.id}/archive`, {
    expectedVersion: task.version,
  });
}

/** Logs an activity through the API as `email` (a member of `orgSlug`). */
export async function apiCreateActivity(
  email: string,
  orgSlug: string,
  body: { type: "NOTE" | "CALL" | "MEETING" | "EMAIL"; body: string } & Record<string, unknown>,
): Promise<void> {
  await apiRequest(email, orgSlug, "activities", body);
}

export async function apiUserId(email: string): Promise<string> {
  return (await apiSession(email)).userId;
}

/** Waits for running CSS transitions and animations to finish, so axe never samples mid-fade. */
export async function waitForAnimations(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running"),
  );
}
