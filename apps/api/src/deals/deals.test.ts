import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Role } from "@atlas/contracts";
import { dealPageSchema, dealSchema, problemDetailsSchema } from "@atlas/contracts";
import type { Deal } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken, TEST_USER_ID } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeSortedCursor, encodeSortedCursor } from "../common/pagination/cursor.js";
import type { DealRecord } from "./deals.repository.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const DEAL_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_USER = "44444444-4444-4444-8444-444444444444";
const PIPELINE_ID = "11111111-1111-4111-8111-111111111111";
const STAGE_ID = "22222222-2222-4222-8222-222222222222";
const BASE = `/api/v1/organizations/${ORG_ID}/deals`;

function record(n: number, overrides: Partial<Deal> = {}): DealRecord {
  const stamp = `2026-10-16T01:00:0${String(n)}.123456+00:00`;
  return {
    deal: {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      name: `Deal ${String(n).padStart(2, "0")}`,
      description: null,
      value: "1250.50",
      currency: "USD",
      expectedCloseDate: null,
      closedAt: null,
      companyId: null,
      company: null,
      primaryContactId: null,
      primaryContact: null,
      ownerId: TEST_USER_ID,
      pipelineId: PIPELINE_ID,
      pipeline: { id: PIPELINE_ID, name: "Sales pipeline" },
      stageId: STAGE_ID,
      stage: { id: STAGE_ID, name: "Lead", type: "OPEN" },
      version: 1,
      createdAt: new Date(stamp).toISOString(),
      updatedAt: new Date(stamp).toISOString(),
      archivedAt: null,
      ...overrides,
    },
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
  t.deals.list.mockReset().mockResolvedValue([]);
  t.deals.findById.mockReset().mockResolvedValue(null);
  t.deals.resolvePlacement
    .mockReset()
    .mockResolvedValue({ pipelineId: PIPELINE_ID, stageId: STAGE_ID });
  t.deals.create
    .mockReset()
    .mockImplementation((_c, _org, values) =>
      Promise.resolve(record(1, { ownerId: values.owner_id ?? null })),
    );
  t.deals.update.mockReset().mockResolvedValue(record(1, { version: 2 }));
});

describe("deals: access", () => {
  it("answers 401 without a token and 404 to a non-member on every route", async () => {
    expect((await api().get(BASE)).status).toBe(401);
    t.membership.findRole.mockResolvedValue(null);
    const calls = [
      () => api().get(BASE),
      () => api().post(BASE).send({ name: "A" }),
      () => api().get(`${BASE}/${DEAL_ID}`),
      () => api().patch(`${BASE}/${DEAL_ID}`).send({ expectedVersion: 1, name: "A" }),
      () => api().post(`${BASE}/${DEAL_ID}/move`).send({ stageId: STAGE_ID, expectedVersion: 1 }),
      () => api().post(`${BASE}/${DEAL_ID}/archive`).send({ expectedVersion: 1 }),
      () => api().post(`${BASE}/${DEAL_ID}/unarchive`).send({ expectedVersion: 1 }),
    ];
    for (const call of calls) expect((await call().set(auth())).status).toBe(404);
    expect(t.deals.list).not.toHaveBeenCalled();
    expect(t.deals.create).not.toHaveBeenCalled();
  });
});

describe("POST deals", () => {
  it("creates with 201, defaulting owner, currency and placement; the value stays a string", async () => {
    const res = await api()
      .post(BASE)
      .set(auth())
      .send({ name: "  Big deal ", value: "1250.5", description: "" });
    expect(res.status).toBe(201);
    dealSchema.parse(res.body);
    expect(t.deals.resolvePlacement).toHaveBeenCalledWith(expect.anything(), ORG_ID, {
      pipelineId: undefined,
      stageId: undefined,
    });
    const [, orgId, values, placement] = t.deals.create.mock.calls[0] ?? [];
    expect(orgId).toBe(ORG_ID);
    expect(values).toEqual({
      name: "Big deal",
      value: "1250.50",
      description: null,
      currency: "USD",
      owner_id: TEST_USER_ID,
    });
    expect(typeof (values as { value?: unknown }).value).toBe("string");
    expect(placement).toEqual({ pipelineId: PIPELINE_ID, stageId: STAGE_ID });
  });

  it("logs the operation and ids but never the value or the description", async () => {
    await api()
      .post(BASE)
      .set(auth())
      .send({ name: "Secret", value: "424242.42", description: "confidential words" })
      .expect(201);
    const log = t.logs.lines().find((line) => line["operation"] === "deal.create");
    expect(log).toMatchObject({ organizationId: ORG_ID, userId: TEST_USER_ID });
    expect(log).toHaveProperty("dealId");
    expect(log).toHaveProperty("durationMs");
    const all = t.logs.text();
    expect(all).not.toContain("424242.42");
    expect(all).not.toContain("confidential words");
  });

  it("a rep may create a deal owned by themselves only", async () => {
    await api().post(BASE).set(auth()).send({ name: "Mine", ownerId: TEST_USER_ID }).expect(201);
    for (const ownerId of [OTHER_USER, null]) {
      const res = await api().post(BASE).set(auth()).send({ name: "Theirs", ownerId });
      expect(res.status).toBe(403);
      expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
    }
    expect(t.deals.create).toHaveBeenCalledTimes(1);
  });

  it("a manager may create for another owner, or leave the deal unowned", async () => {
    as("MANAGER");
    await api().post(BASE).set(auth()).send({ name: "A", ownerId: OTHER_USER }).expect(201);
    await api().post(BASE).set(auth()).send({ name: "B", ownerId: null }).expect(201);
    expect(t.deals.create.mock.calls.map((call) => call[2].owner_id)).toEqual([OTHER_USER, null]);
  });

  it("passes the requested pipeline and stage to the placement lookup", async () => {
    const pipelineId = randomUUID();
    const stageId = randomUUID();
    await api().post(BASE).set(auth()).send({ name: "A", pipelineId, stageId }).expect(201);
    expect(t.deals.resolvePlacement).toHaveBeenCalledWith(expect.anything(), ORG_ID, {
      pipelineId,
      stageId,
    });
  });

  it("maps placement and foreign key failures to 422 codes", async () => {
    for (const [code, status] of [
      ["PIPELINE_NOT_FOUND", 422],
      ["STAGE_NOT_IN_PIPELINE", 422],
    ] as const) {
      t.deals.resolvePlacement.mockRejectedValueOnce(new DomainError(code));
      const res = await api().post(BASE).set(auth()).send({ name: "A", stageId: randomUUID() });
      expect(res.status).toBe(status);
      expect(problemDetailsSchema.parse(res.body).code).toBe(code);
    }
    for (const code of ["COMPANY_NOT_FOUND", "CONTACT_NOT_FOUND", "OWNER_NOT_MEMBER"] as const) {
      t.deals.create.mockRejectedValueOnce(new DomainError(code));
      const res = await api().post(BASE).set(auth()).send({ name: "A" });
      expect(res.status).toBe(422);
      expect(problemDetailsSchema.parse(res.body).code).toBe(code);
    }
  });

  it.each([
    "organizationId",
    "id",
    "version",
    "closedAt",
    "createdAt",
    "expectedVersion",
    "pipelineStageId",
  ])("rejects %s in the body with 400 and never reaches the repository", async (key) => {
    const res = await api()
      .post(BASE)
      .set(auth())
      .send({ name: "A", [key]: randomUUID() });
    expect(res.status).toBe(400);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    expect(t.deals.create).not.toHaveBeenCalled();
  });

  it.each([
    ["a JSON number", 12.5],
    ["an exponent", "1e3"],
    ["a negative amount", "-5"],
    ["three decimals", "1.234"],
    ["a leading zero", "01"],
  ])("rejects money as %s with 400 and the human message", async (_label, value) => {
    const res = await api().post(BASE).set(auth()).send({ name: "A", value });
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.errors).toEqual([
      { path: "value", message: "Enter an amount like 1250 or 1250.50" },
    ]);
    expect(t.deals.create).not.toHaveBeenCalled();
  });
});

describe("GET deals/:id", () => {
  it("404s an unknown deal and 400s a malformed id", async () => {
    expect((await api().get(`${BASE}/${DEAL_ID}`).set(auth())).status).toBe(404);
    expect((await api().get(`${BASE}/not-a-uuid`).set(auth())).status).toBe(400);
    expect(t.deals.findById).toHaveBeenCalledWith(expect.anything(), ORG_ID, DEAL_ID);
  });

  it("returns the deal to any member, whoever owns it", async () => {
    t.deals.findById.mockResolvedValue(record(1, { ownerId: OTHER_USER }));
    const res = await api().get(`${BASE}/${DEAL_ID}`).set(auth());
    expect(res.status).toBe(200);
    expect(dealSchema.parse(res.body).value).toBe("1250.50");
  });
});

describe("PATCH deals/:id: own vs all (D-054)", () => {
  it("requires expectedVersion and at least one field", async () => {
    expect((await api().patch(`${BASE}/${DEAL_ID}`).set(auth()).send({ name: "A" })).status).toBe(
      400,
    );
    expect(
      (await api().patch(`${BASE}/${DEAL_ID}`).set(auth()).send({ expectedVersion: 1 })).status,
    ).toBe(400);
    expect(t.deals.update).not.toHaveBeenCalled();
  });

  it("has no way to change the stage or pipeline", async () => {
    for (const key of ["pipelineId", "stageId", "pipelineStageId", "closedAt"]) {
      const res = await api()
        .patch(`${BASE}/${DEAL_ID}`)
        .set(auth())
        .send({ expectedVersion: 1, [key]: randomUUID() });
      expect(res.status, key).toBe(400);
    }
    expect(t.deals.update).not.toHaveBeenCalled();
  });

  it("a rep updates their own deal, passing only the sent fields and the version", async () => {
    t.deals.findById.mockResolvedValue(record(1, { ownerId: TEST_USER_ID }));
    const res = await api()
      .patch(`${BASE}/${DEAL_ID}`)
      .set(auth())
      .send({ expectedVersion: 3, value: "7.5", expectedCloseDate: null });
    expect(res.status).toBe(200);
    expect(t.deals.update).toHaveBeenCalledWith(expect.anything(), ORG_ID, DEAL_ID, 3, {
      value: "7.50",
      expected_close_date: null,
    });
  });

  it("maps link fields to their columns", async () => {
    t.deals.findById.mockResolvedValue(record(1, { ownerId: TEST_USER_ID }));
    await api()
      .patch(`${BASE}/${DEAL_ID}`)
      .set(auth())
      .send({
        expectedVersion: 3,
        currency: "EUR",
        companyId: "11111111-1111-4111-8111-111111111111",
        primaryContactId: "22222222-2222-4222-8222-222222222222",
        ownerId: TEST_USER_ID,
      })
      .expect(200);
    expect(t.deals.update).toHaveBeenCalledWith(expect.anything(), ORG_ID, DEAL_ID, 3, {
      currency: "EUR",
      company_id: "11111111-1111-4111-8111-111111111111",
      primary_contact_id: "22222222-2222-4222-8222-222222222222",
      owner_id: TEST_USER_ID,
    });
  });

  it("a rep cannot change a colleague's or an unowned deal (403, nothing written)", async () => {
    for (const ownerId of [OTHER_USER, null]) {
      t.deals.findById.mockResolvedValue(record(1, { ownerId }));
      const res = await api()
        .patch(`${BASE}/${DEAL_ID}`)
        .set(auth())
        .send({ expectedVersion: 1, name: "Hijack" });
      expect(res.status).toBe(403);
      expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
    }
    expect(t.deals.update).not.toHaveBeenCalled();
  });

  it("a rep cannot reassign their own deal away, but may 'assign' it to themselves", async () => {
    t.deals.findById.mockResolvedValue(record(1, { ownerId: TEST_USER_ID }));
    for (const ownerId of [OTHER_USER, null]) {
      const res = await api()
        .patch(`${BASE}/${DEAL_ID}`)
        .set(auth())
        .send({ expectedVersion: 1, ownerId });
      expect(res.status).toBe(403);
    }
    expect(t.deals.update).not.toHaveBeenCalled();
    await api()
      .patch(`${BASE}/${DEAL_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, ownerId: TEST_USER_ID })
      .expect(200);
  });

  it.each(["MANAGER", "ADMIN", "OWNER"] as const)(
    "a %s changes any deal and may reassign it",
    async (role) => {
      as(role);
      t.deals.findById.mockResolvedValue(record(1, { ownerId: OTHER_USER }));
      await api()
        .patch(`${BASE}/${DEAL_ID}`)
        .set(auth())
        .send({ expectedVersion: 1, ownerId: TEST_USER_ID })
        .expect(200);
      expect(t.deals.update).toHaveBeenCalled();
    },
  );

  it("404s an unknown deal before any permission check", async () => {
    const res = await api()
      .patch(`${BASE}/${DEAL_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, name: "A" });
    expect(res.status).toBe(404);
  });

  it("passes VERSION_CONFLICT through as 409", async () => {
    t.deals.findById.mockResolvedValue(record(1));
    t.deals.update.mockRejectedValue(new DomainError("VERSION_CONFLICT"));
    const res = await api()
      .patch(`${BASE}/${DEAL_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, name: "A" });
    expect(res.status).toBe(409);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VERSION_CONFLICT");
  });
});

describe("archive / unarchive", () => {
  it("archives with a version-checked update that sets archived_at", async () => {
    t.deals.findById.mockResolvedValue(record(1));
    t.deals.update.mockResolvedValue(
      record(1, { version: 2, archivedAt: "2026-10-16T02:00:00.000Z" }),
    );
    const res = await api()
      .post(`${BASE}/${DEAL_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expect(res.status).toBe(200);
    expect(t.deals.update.mock.calls[0]?.[3]).toBe(1);
    expect(t.deals.update.mock.calls[0]?.[4].archived_at).toEqual(expect.any(String));
    expect(t.logs.lines().some((line) => line["operation"] === "deal.archive")).toBe(true);
  });

  it("a rep cannot archive or unarchive a colleague's deal (403)", async () => {
    t.deals.findById.mockResolvedValue(record(1, { ownerId: OTHER_USER }));
    for (const action of ["archive", "unarchive"]) {
      const res = await api()
        .post(`${BASE}/${DEAL_ID}/${action}`)
        .set(auth())
        .send({ expectedVersion: 1 });
      expect(res.status, action).toBe(403);
    }
    expect(t.deals.update).not.toHaveBeenCalled();
  });

  it("a manager archives a rep's deal", async () => {
    as("MANAGER");
    t.deals.findById.mockResolvedValue(record(1, { ownerId: OTHER_USER }));
    await api()
      .post(`${BASE}/${DEAL_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(t.deals.update).toHaveBeenCalled();
  });

  it("is idempotent when already archived: 200, no write", async () => {
    t.deals.findById.mockResolvedValue(
      record(1, { archivedAt: "2026-10-16T02:00:00.000Z", version: 5 }),
    );
    const res = await api()
      .post(`${BASE}/${DEAL_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expect(res.status).toBe(200);
    expect((res.body as Deal).version).toBe(5);
    expect(t.deals.update).not.toHaveBeenCalled();
  });

  it("unarchives by clearing archived_at; an active deal is a no-op", async () => {
    t.deals.findById.mockResolvedValue(record(1, { archivedAt: "2026-10-16T02:00:00.000Z" }));
    await api()
      .post(`${BASE}/${DEAL_ID}/unarchive`)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(t.deals.update.mock.calls[0]?.[4]).toEqual({ archived_at: null });
    t.deals.update.mockClear();
    t.deals.findById.mockResolvedValue(record(1));
    await api()
      .post(`${BASE}/${DEAL_ID}/unarchive`)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(t.deals.update).not.toHaveBeenCalled();
  });

  it("404s an unknown deal", async () => {
    expect(
      (await api().post(`${BASE}/${DEAL_ID}/archive`).set(auth()).send({ expectedVersion: 1 }))
        .status,
    ).toBe(404);
  });
});

describe("POST deals/:dealId/move", () => {
  const body = { stageId: STAGE_ID, expectedVersion: 3 };

  beforeEach(() => {
    t.deals.moveToStage.mockReset().mockResolvedValue({
      record: record(1, { version: 4 }),
      fromStageId: "55555555-5555-4555-8555-555555555555",
      moved: true,
    });
  });

  it("passes the route ids and body to the repository and returns the moved deal", async () => {
    const res = await api().post(`${BASE}/${DEAL_ID}/move`).set(auth()).send(body);
    expect(res.status).toBe(200);
    expect(dealSchema.parse(res.body).version).toBe(4);
    expect(t.deals.moveToStage).toHaveBeenCalledWith(
      expect.anything(),
      ORG_ID,
      DEAL_ID,
      STAGE_ID,
      3,
      expect.stringMatching(/^req_/),
      expect.stringMatching(/^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/),
    );
  });

  it("logs ids only, never the value or description", async () => {
    await api().post(`${BASE}/${DEAL_ID}/move`).set(auth()).send(body).expect(200);
    const line = t.logs.lines().find((entry) => entry["operation"] === "deals.move");
    expect(line).toMatchObject({ dealId: DEAL_ID, toStageId: STAGE_ID, moved: true });
    expect(line).not.toHaveProperty("value");
    expect(line).not.toHaveProperty("description");
    // The exact fixture value (requestId hex is random and may contain "1250" by chance).
    expect(JSON.stringify(line)).not.toContain("1250.50");
  });

  it("surfaces the RPC's domain errors as Problem Details", async () => {
    t.deals.moveToStage.mockRejectedValue(new DomainError("DEAL_ARCHIVED"));
    const res = await api().post(`${BASE}/${DEAL_ID}/move`).set(auth()).send(body);
    expect(res.status).toBe(409);
    expect(problemDetailsSchema.parse(res.body).code).toBe("DEAL_ARCHIVED");
  });

  it("rejects extra keys, a bad uuid, a bad deal id and a missing version with 400", async () => {
    for (const bad of [
      { ...body, pipelineId: STAGE_ID },
      { ...body, stageId: "nope" },
      { stageId: STAGE_ID },
    ]) {
      expect((await api().post(`${BASE}/${DEAL_ID}/move`).set(auth()).send(bad)).status).toBe(400);
    }
    expect((await api().post(`${BASE}/nope/move`).set(auth()).send(body)).status).toBe(400);
    expect(t.deals.moveToStage).not.toHaveBeenCalled();
  });
});

describe("GET deals (list)", () => {
  it("defaults to newest first, 25 per page (asks for 26), all statuses, active only", async () => {
    await api().get(BASE).set(auth()).expect(200);
    expect(t.deals.list).toHaveBeenCalledWith(expect.anything(), ORG_ID, 26, {
      sort: "created_at",
      dir: "desc",
      after: undefined,
      pipelineId: undefined,
      stageId: undefined,
      status: "all",
      ownerId: undefined,
      companyId: undefined,
      contactId: undefined,
      archived: "active",
      q: undefined,
    });
  });

  it("rejects limit 101, unknown sorts and unknown statuses with 400", async () => {
    expect((await api().get(`${BASE}?limit=101`).set(auth())).status).toBe(400);
    expect((await api().get(`${BASE}?sort=stage`).set(auth())).status).toBe(400);
    expect((await api().get(`${BASE}?status=maybe`).set(auth())).status).toBe(400);
    expect(t.deals.list).not.toHaveBeenCalled();
  });

  it("returns a value cursor that carries the exact money text", async () => {
    t.deals.list.mockResolvedValue([
      record(1, { value: "0.10" }),
      record(2, { value: "0.20" }),
      record(3, { value: "0.30" }),
    ]);
    const res = await api().get(`${BASE}?limit=2&sort=value`).set(auth());
    expect(res.status).toBe(200);
    const page = dealPageSchema.parse(res.body);
    expect(page.items.map((deal) => deal.value)).toEqual(["0.10", "0.20"]);
    expect(decodeSortedCursor(page.nextCursor ?? "")).toEqual({
      sort: "value",
      dir: "desc",
      value: "0.20",
      id: record(2).deal.id,
    });
  });

  it("returns a timestamp cursor at full precision, and none on the last page", async () => {
    t.deals.list.mockResolvedValue([record(1), record(2), record(3)]);
    const page = dealPageSchema.parse(
      (await api().get(`${BASE}?limit=2&sort=createdAt`).set(auth())).body,
    );
    expect(decodeSortedCursor(page.nextCursor ?? "").value).toBe(
      "2026-10-16T01:00:02.123456+00:00",
    );
    t.deals.list.mockResolvedValue([record(1)]);
    const last = await api().get(`${BASE}?limit=2`).set(auth());
    expect(dealPageSchema.parse(last.body).nextCursor).toBeNull();
  });

  it("mints name and updated-at cursors from the row", async () => {
    t.deals.list.mockResolvedValue([record(1), record(2), record(3)]);
    const byName = dealPageSchema.parse(
      (await api().get(`${BASE}?limit=2&sort=name&dir=asc`).set(auth())).body,
    );
    expect(decodeSortedCursor(byName.nextCursor ?? "")).toEqual({
      sort: "name",
      dir: "asc",
      value: "Deal 02",
      id: record(2).deal.id,
    });
    t.deals.list.mockResolvedValue([record(1), record(2), record(3)]);
    const byUpdated = dealPageSchema.parse(
      (await api().get(`${BASE}?limit=2&sort=updatedAt&dir=desc`).set(auth())).body,
    );
    expect(decodeSortedCursor(byUpdated.nextCursor ?? "")).toMatchObject({
      sort: "updatedAt",
      dir: "desc",
      value: "2026-10-16T01:00:02.123456+00:00",
    });
  });

  it("refuses a cursor minted for another sort or direction (400) and a garbage cursor", async () => {
    const cursor = encodeSortedCursor({
      sort: "value",
      dir: "desc",
      value: "1.00",
      id: record(1).deal.id,
    });
    for (const query of [`sort=name&cursor=${cursor}`, `dir=asc&cursor=${cursor}`, "cursor=%%%"]) {
      const res = await api().get(`${BASE}?${query}`).set(auth());
      expect(res.status, query).toBe(400);
      expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    }
    expect(t.deals.list).not.toHaveBeenCalled();
  });

  it("passes a matching cursor and the filters to the repository", async () => {
    const cursor = encodeSortedCursor({
      sort: "value",
      dir: "desc",
      value: "1250.50",
      id: record(1).deal.id,
    });
    const ids = { pipelineId: randomUUID(), stageId: randomUUID(), ownerId: randomUUID() };
    const companyId = randomUUID();
    const contactId = randomUUID();
    await api()
      .get(
        `${BASE}?sort=value&cursor=${cursor}&pipelineId=${ids.pipelineId}&stageId=${ids.stageId}&ownerId=${ids.ownerId}&companyId=${companyId}&contactId=${contactId}&status=won&archived=all&q=%20big%20`,
      )
      .set(auth())
      .expect(200);
    expect(t.deals.list.mock.calls[0]?.[3]).toEqual({
      sort: "value",
      dir: "desc",
      after: { value: "1250.50", id: record(1).deal.id },
      ...ids,
      companyId,
      contactId,
      status: "won",
      archived: "all",
      q: "big",
    });
  });
});
