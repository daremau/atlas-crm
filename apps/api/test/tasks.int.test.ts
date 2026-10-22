import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  activityPageSchema,
  companySchema,
  contactSchema,
  dealSchema,
  organizationSchema,
  problemDetailsSchema,
  taskPageSchema,
  taskSchema,
} from "@atlas/contracts";
import type { Task } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// CRM-028 against local Supabase: real Auth, RLS own/all, the column grants, list_tasks and the
// complete_task / reopen_task RPCs (security definer) with their audit and activity rows.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let manager: TestUser;
let rep: TestUser;
let rep2: TestUser;
let outsider: TestUser;
let orgId: string;
let companyId: string;
let contactId: string;
let dealId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const url = () => `/api/v1/organizations/${orgId}/tasks`;

function problemCode(res: request.Response): string {
  return problemDetailsSchema.parse(res.body).code;
}

async function createTask(user: TestUser, body: Record<string, unknown> = {}): Promise<Task> {
  const res = await api()
    .post(url())
    .set(bearer(user))
    .send({ title: "Follow up", ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return taskSchema.parse(res.body);
}

async function listTasks(user: TestUser, query: Record<string, string | number> = {}) {
  const res = await api().get(url()).set(bearer(user)).query(query);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return taskPageSchema.parse(res.body);
}

function post(user: TestUser, task: { id: string }, action: string, expectedVersion: number) {
  return api().post(`${url()}/${task.id}/${action}`).set(bearer(user)).send({ expectedVersion });
}

async function auditCount(taskId: string): Promise<number | null> {
  const { count } = await getAdminClient()
    .from("audit_events")
    .select("id", { count: "exact", head: true })
    .eq("entity_id", taskId);
  return count;
}

async function completedActivities(taskId: string): Promise<number | null> {
  const { count } = await getAdminClient()
    .from("activities")
    .select("id", { count: "exact", head: true })
    .eq("metadata->>taskId", taskId);
  return count;
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, manager, rep, rep2, outsider] = await Promise.all([
    createTestUser({ displayName: "Task Owner" }),
    createTestUser({ displayName: "Task Manager" }),
    createTestUser({ displayName: "Task Rep" }),
    createTestUser({ displayName: "Task Rep Two" }),
    createTestUser({ displayName: "Task Outsider" }),
  ]);
  const created = await api()
    .post("/api/v1/organizations")
    .set(bearer(owner))
    .send({ name: "Tasks", slug: `tk-${randomUUID().slice(0, 13)}` });
  expect(created.status).toBe(201);
  orgId = organizationSchema.parse(created.body).id;
  await adminAddMember(orgId, manager.id, "MANAGER");
  await adminAddMember(orgId, rep.id, "SALES_REP");
  await adminAddMember(orgId, rep2.id, "SALES_REP");

  const base = `/api/v1/organizations/${orgId}`;
  const company = await api().post(`${base}/companies`).set(bearer(owner)).send({ name: "Acme" });
  companyId = companySchema.parse(company.body).id;
  const contact = await api()
    .post(`${base}/contacts`)
    .set(bearer(owner))
    .send({ firstName: "Ann", companyId });
  contactId = contactSchema.parse(contact.body).id;
  const deal = await api().post(`${base}/deals`).set(bearer(owner)).send({ name: "Big deal" });
  dealId = dealSchema.parse(deal.body).id;
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("create, read and update", () => {
  it("creates a task assigned to the caller, with embedded links", async () => {
    const task = await createTask(rep, {
      title: "  Send proposal ",
      priority: "HIGH",
      dueAt: "2030-01-02T09:00:00+02:00",
      companyId,
      contactId,
      dealId,
    });
    expect(task).toMatchObject({
      title: "Send proposal",
      priority: "HIGH",
      status: "OPEN",
      dueAt: "2030-01-02T07:00:00.000Z",
      completedAt: null,
      assignedTo: rep.id,
      createdBy: rep.id,
      company: { id: companyId, name: "Acme", archived: false },
      contact: { id: contactId, fullName: "Ann", archived: false },
      deal: { id: dealId, name: "Big deal", archived: false },
      version: 1,
    });
    const read = await api().get(`${url()}/${task.id}`).set(bearer(rep2));
    expect(read.status).toBe(200);
    expect(taskSchema.parse(read.body)).toEqual(task);
  });

  it("a rep cannot create a task for someone else; a manager can, or leave it unassigned", async () => {
    for (const assignedTo of [rep2.id, null]) {
      const res = await api().post(url()).set(bearer(rep)).send({ title: "x", assignedTo });
      expect(res.status).toBe(403);
      expect(problemCode(res)).toBe("FORBIDDEN");
    }
    expect((await createTask(manager, { assignedTo: rep2.id })).assignedTo).toBe(rep2.id);
    expect((await createTask(manager, { assignedTo: null })).assignedTo).toBeNull();
  });

  it("answers 422 for a non-member assignee and for unknown links", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ assignedTo: outsider.id }, "ASSIGNEE_NOT_MEMBER"],
      [{ companyId: randomUUID() }, "COMPANY_NOT_FOUND"],
      [{ contactId: randomUUID() }, "CONTACT_NOT_FOUND"],
      [{ dealId: randomUUID() }, "DEAL_NOT_FOUND"],
    ];
    for (const [body, code] of cases) {
      const res = await api()
        .post(url())
        .set(bearer(owner))
        .send({ title: "x", ...body });
      expect(res.status, code).toBe(422);
      expect(problemCode(res)).toBe(code);
    }
  });

  it.each(["status", "completedAt", "createdBy", "organizationId", "version"])(
    "rejects %s in a create body (mass assignment)",
    async (key) => {
      const res = await api()
        .post(url())
        .set(bearer(owner))
        .send({ title: "x", [key]: key === "version" ? 2 : randomUUID() });
      expect(res.status).toBe(400);
    },
  );

  it("updates with a version check; clears fields with null; 409 when stale", async () => {
    const task = await createTask(rep, { dueAt: "2030-01-01T00:00:00Z", dealId });
    const res = await api()
      .patch(`${url()}/${task.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, title: "Renamed", dueAt: null, dealId: null });
    expect(res.status).toBe(200);
    expect(taskSchema.parse(res.body)).toMatchObject({
      title: "Renamed",
      dueAt: null,
      dealId: null,
      deal: null,
      version: 2,
    });
    const stale = await api()
      .patch(`${url()}/${task.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, title: "Again" });
    expect(stale.status).toBe(409);
    expect(problemCode(stale)).toBe("VERSION_CONFLICT");
  });

  it("a rep cannot change a colleague's task nor hand their own away; a manager can", async () => {
    const theirs = await createTask(rep2);
    const res = await api()
      .patch(`${url()}/${theirs.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, title: "Mine now" });
    expect(res.status).toBe(403);
    const mine = await createTask(rep);
    const away = await api()
      .patch(`${url()}/${mine.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, assignedTo: rep2.id });
    expect(away.status).toBe(403);
    const reassigned = await api()
      .patch(`${url()}/${mine.id}`)
      .set(bearer(manager))
      .send({ expectedVersion: 1, assignedTo: rep2.id });
    expect(reassigned.status).toBe(200);
    expect(taskSchema.parse(reassigned.body).assignedTo).toBe(rep2.id);
  });

  it("rejects a status change through PATCH (D-068)", async () => {
    const task = await createTask(rep);
    const res = await api()
      .patch(`${url()}/${task.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, status: "COMPLETED" });
    expect(res.status).toBe(400);
  });

  it("answers 404 for an unknown task", async () => {
    const res = await api().get(`${url()}/${randomUUID()}`).set(bearer(owner));
    expect(res.status).toBe(404);
  });
});

describe("complete, reopen and archive", () => {
  it("completes atomically: one audit row, one SYSTEM activity on the linked deal", async () => {
    const task = await createTask(rep, { title: "Send contract", dealId, companyId });
    const res = await post(rep, task, "complete", 1);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const completed = taskSchema.parse(res.body);
    expect(completed).toMatchObject({ status: "COMPLETED", version: 2 });
    expect(completed.completedAt).not.toBeNull();
    expect(await auditCount(task.id)).toBe(1);
    expect(await completedActivities(task.id)).toBe(1);

    // The activity reaches the deal timeline and parses as the contract's metadata.
    const timeline = await api()
      .get(`/api/v1/organizations/${orgId}/activities`)
      .set(bearer(rep2))
      .query({ dealId });
    expect(timeline.status).toBe(200);
    const entry = activityPageSchema
      .parse(timeline.body)
      .items.find((item) => item.metadata?.kind === "task.completed");
    expect(entry).toMatchObject({
      type: "SYSTEM",
      body: null,
      actorId: rep.id,
      companyId,
      dealId,
      metadata: { kind: "task.completed", taskId: task.id, title: "Send contract" },
    });
  });

  it("completing twice is a no-op; reopening writes an audit row but no activity", async () => {
    const task = await createTask(rep, { dealId });
    expect((await post(rep, task, "complete", 1)).status).toBe(200);
    const again = await post(rep, task, "complete", 2);
    expect(again.status).toBe(200);
    expect(taskSchema.parse(again.body).version).toBe(2);
    expect(await auditCount(task.id)).toBe(1);

    const reopened = await post(rep, task, "reopen", 2);
    expect(reopened.status).toBe(200);
    expect(taskSchema.parse(reopened.body)).toMatchObject({
      status: "OPEN",
      completedAt: null,
      version: 3,
    });
    expect(await auditCount(task.id)).toBe(2);
    expect(await completedActivities(task.id)).toBe(1);
  });

  it("a standalone task completes with an audit row and no activity", async () => {
    const task = await createTask(manager, { assignedTo: null });
    expect((await post(manager, task, "complete", 1)).status).toBe(200);
    expect(await auditCount(task.id)).toBe(1);
    expect(await completedActivities(task.id)).toBe(0);
  });

  it("refuses with the RPC's codes", async () => {
    const theirs = await createTask(rep2);
    const forbidden = await post(rep, theirs, "complete", 1);
    expect(forbidden.status).toBe(403);
    expect(problemCode(forbidden)).toBe("FORBIDDEN");

    const stale = await post(rep2, theirs, "complete", 5);
    expect(stale.status).toBe(409);
    expect(problemCode(stale)).toBe("VERSION_CONFLICT");

    const missing = await post(rep, { id: randomUUID() }, "complete", 1);
    expect(missing.status).toBe(404);

    const archived = await post(rep2, theirs, "archive", 1);
    expect(archived.status).toBe(200);
    const refused = await post(rep2, theirs, "complete", 2);
    expect(refused.status).toBe(409);
    expect(problemCode(refused)).toBe("TASK_ARCHIVED");
    expect(await auditCount(theirs.id)).toBe(0);
  });

  it("two parallel completes with one version: one 200, one 409, one audit row", async () => {
    const task = await createTask(rep, { dealId });
    const results = await Promise.all([
      post(rep, task, "complete", 1),
      post(manager, task, "complete", 1),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await auditCount(task.id)).toBe(1);
    expect(await completedActivities(task.id)).toBe(1);
  });

  it("archive and unarchive are idempotent and version-checked", async () => {
    const task = await createTask(rep);
    expect((await post(rep, task, "archive", 1)).status).toBe(200);
    const again = await post(rep, task, "archive", 1);
    expect(again.status).toBe(200);
    expect(taskSchema.parse(again.body).version).toBe(2);
    expect((await post(rep, task, "unarchive", 1)).status).toBe(409);
    const restored = await post(rep, task, "unarchive", 2);
    expect(taskSchema.parse(restored.body)).toMatchObject({ archivedAt: null, version: 3 });
  });
});

describe("list", () => {
  let listOrg: string;
  const listUrl = () => `/api/v1/organizations/${listOrg}/tasks`;
  const titles = (page: { items: Task[] }) => page.items.map((task) => task.title);

  async function make(user: TestUser, body: Record<string, unknown>): Promise<Task> {
    const res = await api()
      .post(listUrl())
      .set(bearer(user))
      .send({ title: "x", ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return taskSchema.parse(res.body);
  }

  async function list(user: TestUser, query: Record<string, string | number> = {}) {
    const res = await api().get(listUrl()).set(bearer(user)).query(query);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return taskPageSchema.parse(res.body);
  }

  beforeAll(async () => {
    // A fresh organization so the filters see only these rows.
    const created = await api()
      .post("/api/v1/organizations")
      .set(bearer(manager))
      .send({ name: "Task list", slug: `tl-${randomUUID().slice(0, 13)}` });
    listOrg = organizationSchema.parse(created.body).id;
    await adminAddMember(listOrg, rep.id, "SALES_REP");
    const listDeal = await api()
      .post(`/api/v1/organizations/${listOrg}/deals`)
      .set(bearer(manager))
      .send({ name: "List deal" });
    const listDealId = dealSchema.parse(listDeal.body).id;

    await make(rep, { title: "Overdue call", dueAt: "2001-01-01T10:00:00Z" });
    await make(rep, { title: "Soon", dueAt: "2099-01-01T10:00:00Z", dealId: listDealId });
    await make(rep, { title: "Undated A" });
    await make(rep, { title: "Undated B" });
    await make(manager, { title: "Manager's", dueAt: "2050-01-01T10:00:00Z" });
    await make(manager, { title: "Nobody's", assignedTo: null });
    const done = await make(rep, { title: "Done 100%_ \\ ok", dueAt: "2001-06-01T00:00:00Z" });
    const completed = await api()
      .post(`${listUrl()}/${done.id}/complete`)
      .set(bearer(rep))
      .send({ expectedVersion: 1 });
    expect(completed.status).toBe(200);
    const archived = await make(rep, { title: "Archived" });
    await api()
      .post(`${listUrl()}/${archived.id}/archive`)
      .set(bearer(rep))
      .send({ expectedVersion: 1 });
  });

  it("defaults to open, active tasks by due date with undated ones last", async () => {
    const page = await list(rep);
    expect(titles(page).slice(0, 3)).toEqual(["Overdue call", "Manager's", "Soon"]);
    expect(titles(page).slice(3).sort()).toEqual(["Nobody's", "Undated A", "Undated B"]);
  });

  it("puts undated tasks last when sorting by due date descending too", async () => {
    const page = await list(rep, { dir: "desc" });
    expect(titles(page).slice(0, 3)).toEqual(["Soon", "Manager's", "Overdue call"]);
  });

  it("pages through the due-date sort, nulls last, without skipping or repeating", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i += 1) {
      const page: { items: Task[]; nextCursor: string | null } = await list(rep, {
        limit: 2,
        ...(cursor === null ? {} : { cursor }),
      });
      seen.push(...titles(page));
      cursor = page.nextCursor;
      if (cursor === null) break;
    }
    expect(seen).toEqual(titles(await list(rep, { limit: 100 })));
    expect(seen).toHaveLength(6);
  });

  it("filters by assignee: me, unassigned, a member id", async () => {
    expect(titles(await list(rep, { assignedTo: "me" })).sort()).toEqual([
      "Overdue call",
      "Soon",
      "Undated A",
      "Undated B",
    ]);
    expect(titles(await list(rep, { assignedTo: "unassigned" }))).toEqual(["Nobody's"]);
    expect(titles(await list(rep, { assignedTo: manager.id }))).toEqual(["Manager's"]);
  });

  it("filters by status, archive state, overdue, due range, deal and title", async () => {
    expect(titles(await list(rep, { status: "completed" }))).toEqual(["Done 100%_ \\ ok"]);
    expect(titles(await list(rep, { status: "all" }))).toContain("Done 100%_ \\ ok");
    expect(titles(await list(rep, { archived: "archived" }))).toEqual(["Archived"]);
    expect(titles(await list(rep, { overdue: "true" }))).toEqual(["Overdue call"]);
    expect(
      titles(
        await list(rep, { dueAfter: "2040-01-01T00:00:00Z", dueBefore: "2099-01-01T10:00:00Z" }),
      ),
    ).toEqual(["Manager's"]);
    expect(titles(await list(rep, { q: "SOON" }))).toEqual(["Soon"]);
    expect(titles(await list(rep, { q: "100%_ \\", status: "all" }))).toEqual(["Done 100%_ \\ ok"]);
    expect(titles(await list(rep, { q: "%" }))).toEqual([]);
    expect(titles(await list(rep, { assignedTo: "me", overdue: "true", status: "all" }))).toEqual([
      "Overdue call",
    ]);
  });

  it("filters by linked record", async () => {
    const page = await list(rep, { status: "all", archived: "all" });
    const soon = page.items.find((task) => task.title === "Soon");
    expect(titles(await list(rep, { dealId: soon?.dealId ?? "" }))).toEqual(["Soon"]);
  });

  it("sorts by creation date newest first", async () => {
    const page = await list(rep, { sort: "createdAt" });
    expect(titles(page)[0]).toBe("Nobody's");
  });

  it("rejects a cursor minted for another sort", async () => {
    const first = await list(rep, { limit: 1 });
    const res = await api()
      .get(listUrl())
      .set(bearer(rep))
      .query({ cursor: first.nextCursor ?? "", sort: "createdAt" });
    expect(res.status).toBe(400);
  });
});

describe("own list", () => {
  it("lists through the caller's client (RLS applies)", async () => {
    const page = await listTasks(owner, { status: "all", archived: "all", limit: 100 });
    expect(page.items.length).toBeGreaterThan(0);
  });
});
