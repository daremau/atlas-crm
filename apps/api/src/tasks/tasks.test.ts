import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Role, Task } from "@atlas/contracts";
import { problemDetailsSchema, taskPageSchema, taskSchema } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken, TEST_USER_ID } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeSortedCursor, encodeSortedCursor } from "../common/pagination/cursor.js";
import type { TaskRecord } from "./tasks.repository.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const TASK_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_USER = "44444444-4444-4444-8444-444444444444";
const BASE = `/api/v1/organizations/${ORG_ID}/tasks`;

function record(
  n: number,
  overrides: Partial<Task> = {},
  dueAtRaw: string | null = null,
): TaskRecord {
  const stamp = `2026-10-22T01:00:0${String(n)}.123456+00:00`;
  return {
    task: {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      title: `Task ${String(n)}`,
      description: null,
      priority: "MEDIUM",
      status: "OPEN",
      dueAt: dueAtRaw === null ? null : new Date(dueAtRaw).toISOString(),
      completedAt: null,
      assignedTo: TEST_USER_ID,
      createdBy: TEST_USER_ID,
      companyId: null,
      company: null,
      contactId: null,
      contact: null,
      dealId: null,
      deal: null,
      version: 1,
      createdAt: new Date(stamp).toISOString(),
      updatedAt: new Date(stamp).toISOString(),
      archivedAt: null,
      ...overrides,
    },
    dueAtRaw,
    createdAtRaw: stamp,
    updatedAtRaw: stamp,
  };
}

let t: TestApp;
let token: string;
const auth = () => ({ Authorization: `Bearer ${token}` });
const api = () => request(httpServer(t.app));

function as(role: Role): void {
  t.membership.findRole.mockResolvedValue(role);
}

function expectCode(res: { status: number; body: unknown }, status: number, code: string): void {
  expect(res.status).toBe(status);
  expect(problemDetailsSchema.parse(res.body).code).toBe(code);
}

beforeAll(async () => {
  t = await createTestApp();
  token = await mintToken(t.keys.privateKey);
});
afterAll(async () => {
  await t.app.close();
});
beforeEach(() => {
  t.logs.clear();
  as("SALES_REP");
  t.tasks.list.mockReset().mockResolvedValue([]);
  t.tasks.findById.mockReset().mockResolvedValue(null);
  t.tasks.create
    .mockReset()
    .mockImplementation((_c, _org, _by, values) =>
      Promise.resolve(record(1, { assignedTo: values.assigned_to ?? null })),
    );
  t.tasks.update.mockReset().mockResolvedValue(record(1, { version: 2 }));
  t.tasks.changeStatus
    .mockReset()
    .mockResolvedValue({ record: record(1, { version: 2 }), changed: true });
});

describe("tasks: access", () => {
  it("answers 401 without a token and 404 to a non-member on every route", async () => {
    expect((await api().get(BASE)).status).toBe(401);
    t.membership.findRole.mockResolvedValue(null);
    const calls = [
      () => api().get(BASE),
      () => api().post(BASE).send({ title: "A" }),
      () => api().get(`${BASE}/${TASK_ID}`),
      () => api().patch(`${BASE}/${TASK_ID}`).send({ expectedVersion: 1, title: "A" }),
      () => api().post(`${BASE}/${TASK_ID}/complete`).send({ expectedVersion: 1 }),
      () => api().post(`${BASE}/${TASK_ID}/reopen`).send({ expectedVersion: 1 }),
      () => api().post(`${BASE}/${TASK_ID}/archive`).send({ expectedVersion: 1 }),
      () => api().post(`${BASE}/${TASK_ID}/unarchive`).send({ expectedVersion: 1 }),
    ];
    for (const call of calls) expect((await call().set(auth())).status).toBe(404);
    expect(t.tasks.list).not.toHaveBeenCalled();
    expect(t.tasks.create).not.toHaveBeenCalled();
    expect(t.tasks.changeStatus).not.toHaveBeenCalled();
  });

  it("answers 400 for a malformed task id", async () => {
    expectCode(await api().get(`${BASE}/not-a-uuid`).set(auth()), 400, "VALIDATION_FAILED");
  });
});

describe("POST tasks", () => {
  it("creates with 201, assigning the caller by default and recording the creator", async () => {
    const res = await api()
      .post(BASE)
      .set(auth())
      .send({ title: "  Call Ann ", description: "", priority: "HIGH" });
    expect(res.status).toBe(201);
    taskSchema.parse(res.body);
    const [, orgId, createdBy, values] = t.tasks.create.mock.calls[0] ?? [];
    expect(orgId).toBe(ORG_ID);
    expect(createdBy).toBe(TEST_USER_ID);
    expect(values).toEqual({
      title: "Call Ann",
      description: null,
      priority: "HIGH",
      assigned_to: TEST_USER_ID,
    });
  });

  it("logs the operation and ids but never the title or the description", async () => {
    await api()
      .post(BASE)
      .set(auth())
      .send({ title: "Secret title", description: "confidential words" })
      .expect(201);
    const log = t.logs.lines().find((line) => line["operation"] === "task.create");
    expect(log).toMatchObject({ organizationId: ORG_ID, userId: TEST_USER_ID });
    expect(log).toHaveProperty("taskId");
    expect(log).toHaveProperty("durationMs");
    const all = t.logs.text();
    expect(all).not.toContain("Secret title");
    expect(all).not.toContain("confidential words");
  });

  it("a rep may create tasks assigned to themselves only", async () => {
    await api()
      .post(BASE)
      .set(auth())
      .send({ title: "Mine", assignedTo: TEST_USER_ID })
      .expect(201);
    for (const assignedTo of [OTHER_USER, null]) {
      const res = await api().post(BASE).set(auth()).send({ title: "Theirs", assignedTo });
      expectCode(res, 403, "FORBIDDEN");
    }
    expect(t.tasks.create).toHaveBeenCalledTimes(1);
  });

  it("a manager may assign someone else, or leave the task unassigned", async () => {
    as("MANAGER");
    await api().post(BASE).set(auth()).send({ title: "A", assignedTo: OTHER_USER }).expect(201);
    await api().post(BASE).set(auth()).send({ title: "B", assignedTo: null }).expect(201);
    expect(t.tasks.create.mock.calls.map((call) => call[3].assigned_to)).toEqual([
      OTHER_USER,
      null,
    ]);
  });

  it("maps foreign key failures to 422 codes", async () => {
    for (const code of [
      "COMPANY_NOT_FOUND",
      "CONTACT_NOT_FOUND",
      "DEAL_NOT_FOUND",
      "ASSIGNEE_NOT_MEMBER",
    ] as const) {
      t.tasks.create.mockRejectedValueOnce(new DomainError(code));
      expectCode(await api().post(BASE).set(auth()).send({ title: "A" }), 422, code);
    }
  });

  it.each(["organizationId", "status", "completedAt", "createdBy", "version", "expectedVersion"])(
    "rejects %s in the body with 400 and never reaches the repository",
    async (key) => {
      const res = await api()
        .post(BASE)
        .set(auth())
        .send({ title: "A", [key]: randomUUID() });
      expectCode(res, 400, "VALIDATION_FAILED");
      expect(t.tasks.create).not.toHaveBeenCalled();
    },
  );
});

describe("GET tasks", () => {
  it("resolves assignedTo=me from the verified user and passes the filters through", async () => {
    const dealId = randomUUID();
    await api()
      .get(BASE)
      .query({
        assignedTo: "me",
        status: "all",
        overdue: "true",
        dealId,
        dueBefore: "2026-11-01T00:00:00Z",
        q: "call",
      })
      .set(auth())
      .expect(200);
    const [, orgId, limit, filters] = t.tasks.list.mock.calls[0] ?? [];
    expect(orgId).toBe(ORG_ID);
    expect(limit).toBe(26);
    expect(filters).toMatchObject({
      sort: "due_at",
      dir: "asc",
      assignedTo: TEST_USER_ID,
      status: "all",
      archived: "active",
      overdue: true,
      dealId,
      dueBefore: "2026-11-01T00:00:00Z",
      q: "call",
    });
  });

  it("passes unassigned and a member id through unchanged", async () => {
    await api().get(BASE).query({ assignedTo: "unassigned" }).set(auth()).expect(200);
    await api().get(BASE).query({ assignedTo: OTHER_USER }).set(auth()).expect(200);
    expect(t.tasks.list.mock.calls.map((call) => call[3].assignedTo)).toEqual([
      "unassigned",
      OTHER_USER,
    ]);
  });

  it("mints a due-date cursor at full precision, and +infinity for an undated last row", async () => {
    t.tasks.list.mockResolvedValueOnce([
      record(1, {}, "2026-11-01T09:00:00.123456+00:00"),
      record(2),
      record(3),
    ]);
    const res = await api().get(BASE).query({ limit: 2 }).set(auth()).expect(200);
    const page = taskPageSchema.parse(res.body);
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeSortedCursor(page.nextCursor ?? "")).toEqual({
      sort: "dueAt",
      dir: "asc",
      value: "infinity",
      id: record(2).task.id,
    });

    t.tasks.list.mockResolvedValueOnce([
      record(1, {}, "2026-11-01T09:00:00.123456+00:00"),
      record(2),
    ]);
    const desc = await api().get(BASE).query({ limit: 1, dir: "desc" }).set(auth()).expect(200);
    expect(decodeSortedCursor(taskPageSchema.parse(desc.body).nextCursor ?? "")).toMatchObject({
      dir: "desc",
      value: "2026-11-01T09:00:00.123456+00:00",
    });
  });

  it("replays a cursor as the keyset and rejects one from another sort", async () => {
    const cursor = encodeSortedCursor({
      sort: "dueAt",
      dir: "asc",
      value: "infinity",
      id: TASK_ID,
    });
    await api().get(BASE).query({ cursor }).set(auth()).expect(200);
    expect(t.tasks.list.mock.calls[0]?.[3].after).toEqual({ value: "infinity", id: TASK_ID });

    const res = await api().get(BASE).query({ cursor, sort: "createdAt" }).set(auth());
    expectCode(res, 400, "VALIDATION_FAILED");
    const bad = encodeSortedCursor({
      sort: "createdAt",
      dir: "desc",
      value: "infinity",
      id: TASK_ID,
    });
    expectCode(
      await api().get(BASE).query({ cursor: bad, sort: "createdAt" }).set(auth()),
      400,
      "VALIDATION_FAILED",
    );
  });

  it("rejects bad filters with 400", async () => {
    for (const query of [
      { assignedTo: "bob" },
      { overdue: "yes" },
      { status: "done" },
      { limit: 101 },
    ]) {
      expectCode(await api().get(BASE).query(query).set(auth()), 400, "VALIDATION_FAILED");
    }
  });

  it("mints -infinity for an undated last row in descending order", async () => {
    t.tasks.list.mockResolvedValueOnce([record(1), record(2)]);
    const res = await api().get(BASE).query({ limit: 1, dir: "desc" }).set(auth()).expect(200);
    expect(decodeSortedCursor(taskPageSchema.parse(res.body).nextCursor ?? "")).toMatchObject({
      dir: "desc",
      value: "-infinity",
    });
  });

  it("mints created-at and updated-at cursors at full precision", async () => {
    t.tasks.list.mockResolvedValueOnce([record(1), record(2), record(3)]);
    const created = await api().get(BASE).query({ limit: 2, sort: "createdAt" }).set(auth());
    expect(decodeSortedCursor(taskPageSchema.parse(created.body).nextCursor ?? "")).toMatchObject({
      sort: "createdAt",
      value: "2026-10-22T01:00:02.123456+00:00",
    });
    t.tasks.list.mockResolvedValueOnce([record(1), record(2), record(3)]);
    const updated = await api().get(BASE).query({ limit: 2, sort: "updatedAt" }).set(auth());
    expect(decodeSortedCursor(taskPageSchema.parse(updated.body).nextCursor ?? "")).toMatchObject({
      sort: "updatedAt",
      value: "2026-10-22T01:00:02.123456+00:00",
    });
  });

  it("answers a single task and 404s a missing one", async () => {
    t.tasks.findById.mockResolvedValueOnce(record(1));
    const res = await api().get(`${BASE}/${TASK_ID}`).set(auth()).expect(200);
    expect(res.body).toMatchObject({ id: record(1).task.id });
    t.tasks.findById.mockResolvedValueOnce(null);
    expectCode(await api().get(`${BASE}/${TASK_ID}`).set(auth()), 404, "NOT_FOUND");
  });

  it("answers 404 for a missing task", async () => {
    t.tasks.findById.mockResolvedValueOnce(null);
    expectCode(await api().get(`${BASE}/${TASK_ID}`).set(auth()), 404, "NOT_FOUND");
  });
});

describe("PATCH tasks", () => {
  it("a rep updates their own task", async () => {
    t.tasks.findById.mockResolvedValue(record(1));
    const res = await api()
      .patch(`${BASE}/${TASK_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, title: "New", dueAt: null, dealId: null });
    expect(res.status).toBe(200);
    expect(t.tasks.update).toHaveBeenCalledWith(expect.anything(), ORG_ID, TASK_ID, 1, {
      title: "New",
      due_at: null,
      deal_id: null,
    });
  });

  it("maps link fields to their columns", async () => {
    t.tasks.findById.mockResolvedValue(record(1));
    await api()
      .patch(`${BASE}/${TASK_ID}`)
      .set(auth())
      .send({
        expectedVersion: 1,
        companyId: "11111111-1111-4111-8111-111111111111",
        contactId: "22222222-2222-4222-8222-222222222222",
        dealId: "33333333-3333-4333-8333-333333333333",
      })
      .expect(200);
    expect(t.tasks.update).toHaveBeenCalledWith(expect.anything(), ORG_ID, TASK_ID, 1, {
      company_id: "11111111-1111-4111-8111-111111111111",
      contact_id: "22222222-2222-4222-8222-222222222222",
      deal_id: "33333333-3333-4333-8333-333333333333",
    });
  });

  it("a rep cannot change a colleague's or an unassigned task, nor hand theirs away", async () => {
    for (const assignedTo of [OTHER_USER, null]) {
      t.tasks.findById.mockResolvedValueOnce(record(1, { assignedTo }));
      const res = await api()
        .patch(`${BASE}/${TASK_ID}`)
        .set(auth())
        .send({ expectedVersion: 1, title: "x" });
      expectCode(res, 403, "FORBIDDEN");
    }
    t.tasks.findById.mockResolvedValueOnce(record(1));
    const res = await api()
      .patch(`${BASE}/${TASK_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, assignedTo: OTHER_USER });
    expectCode(res, 403, "FORBIDDEN");
    expect(t.tasks.update).not.toHaveBeenCalled();
  });

  it("a manager changes anyone's task and reassigns it", async () => {
    as("MANAGER");
    t.tasks.findById.mockResolvedValue(record(1, { assignedTo: OTHER_USER }));
    await api()
      .patch(`${BASE}/${TASK_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, assignedTo: null })
      .expect(200);
  });

  it("answers 404 for a missing task and passes a version conflict through", async () => {
    expectCode(
      await api().patch(`${BASE}/${TASK_ID}`).set(auth()).send({ expectedVersion: 1, title: "x" }),
      404,
      "NOT_FOUND",
    );
    t.tasks.findById.mockResolvedValue(record(1));
    t.tasks.update.mockRejectedValueOnce(new DomainError("VERSION_CONFLICT"));
    expectCode(
      await api().patch(`${BASE}/${TASK_ID}`).set(auth()).send({ expectedVersion: 1, title: "x" }),
      409,
      "VERSION_CONFLICT",
    );
  });

  it("rejects a status change through PATCH (D-068)", async () => {
    const res = await api()
      .patch(`${BASE}/${TASK_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, status: "COMPLETED" });
    expectCode(res, 400, "VALIDATION_FAILED");
  });
});

describe("complete and reopen", () => {
  it("call the RPC without a pre-check and log the change", async () => {
    await api()
      .post(`${BASE}/${TASK_ID}/complete`)
      .set(auth())
      .send({ expectedVersion: 3 })
      .expect(200);
    await api()
      .post(`${BASE}/${TASK_ID}/reopen`)
      .set(auth())
      .send({ expectedVersion: 4 })
      .expect(200);
    expect(t.tasks.findById).not.toHaveBeenCalled();
    expect(t.tasks.changeStatus.mock.calls.map((call) => [call[2], call[3], call[4]])).toEqual([
      [TASK_ID, "complete", 3],
      [TASK_ID, "reopen", 4],
    ]);
    const log = t.logs.lines().find((line) => line["operation"] === "task.complete");
    expect(log).toMatchObject({ organizationId: ORG_ID, taskId: TASK_ID, changed: true });
  });

  it.each([
    ["FORBIDDEN", 403],
    ["NOT_FOUND", 404],
    ["TASK_ARCHIVED", 409],
    ["VERSION_CONFLICT", 409],
  ] as const)("maps the RPC's %s", async (code, status) => {
    t.tasks.changeStatus.mockRejectedValueOnce(new DomainError(code));
    const res = await api()
      .post(`${BASE}/${TASK_ID}/complete`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expectCode(res, status, code);
  });

  it("requires expectedVersion and nothing else", async () => {
    for (const body of [{}, { expectedVersion: 1, status: "OPEN" }]) {
      const res = await api().post(`${BASE}/${TASK_ID}/complete`).set(auth()).send(body);
      expectCode(res, 400, "VALIDATION_FAILED");
    }
    expect(t.tasks.changeStatus).not.toHaveBeenCalled();
  });
});

describe("archive and unarchive", () => {
  it("archives a task with a version-checked update", async () => {
    t.tasks.findById.mockResolvedValue(record(1));
    await api()
      .post(`${BASE}/${TASK_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    const values = t.tasks.update.mock.calls[0]?.[4];
    expect(typeof values?.archived_at).toBe("string");
  });

  it("is idempotent when the task is already in the requested state", async () => {
    t.tasks.findById.mockResolvedValue(record(1, { archivedAt: "2026-10-22T00:00:00.000Z" }));
    await api()
      .post(`${BASE}/${TASK_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 9 })
      .expect(200);
    t.tasks.findById.mockResolvedValue(record(1));
    await api()
      .post(`${BASE}/${TASK_ID}/unarchive`)
      .set(auth())
      .send({ expectedVersion: 9 })
      .expect(200);
    expect(t.tasks.update).not.toHaveBeenCalled();
  });

  it("clears archived_at when unarchiving an archived task", async () => {
    t.tasks.findById.mockResolvedValue(record(1, { archivedAt: "2026-10-22T00:00:00.000Z" }));
    await api()
      .post(`${BASE}/${TASK_ID}/unarchive`)
      .set(auth())
      .send({ expectedVersion: 4 })
      .expect(200);
    expect(t.tasks.update).toHaveBeenCalledWith(expect.anything(), ORG_ID, TASK_ID, 4, {
      archived_at: null,
    });
  });

  it("a rep cannot archive a colleague's task", async () => {
    t.tasks.findById.mockResolvedValue(record(1, { assignedTo: OTHER_USER }));
    const res = await api()
      .post(`${BASE}/${TASK_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expectCode(res, 403, "FORBIDDEN");
  });

  it("answers 404 when archiving a missing task", async () => {
    t.tasks.findById.mockResolvedValue(null);
    const res = await api()
      .post(`${BASE}/${TASK_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expectCode(res, 404, "NOT_FOUND");
    expect(t.tasks.update).not.toHaveBeenCalled();
  });
});
