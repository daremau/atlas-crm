import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { companyPageSchema, companySchema, problemDetailsSchema } from "@atlas/contracts";
import type { Company } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken, TEST_USER_ID } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeSortedCursor, encodeSortedCursor } from "../common/pagination/cursor.js";
import type { CompanyRecord } from "./companies.repository.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const COMPANY_ID = "22222222-2222-4222-8222-222222222222";
const BASE = `/api/v1/organizations/${ORG_ID}/companies`;

function record(n: number, overrides: Partial<Company> = {}): CompanyRecord {
  const stamp = `2026-10-16T01:00:0${String(n)}.123456+00:00`;
  return {
    company: {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      ownerId: null,
      name: `Company ${String(n).padStart(2, "0")}`,
      domain: null,
      website: null,
      phone: null,
      industry: null,
      description: null,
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

beforeAll(async () => {
  t = await createTestApp();
  token = await mintToken(t.keys.privateKey);
});
afterAll(async () => {
  await t.app.close();
});
beforeEach(() => {
  t.logs.clear();
  t.membership.findRole.mockReset().mockResolvedValue("SALES_REP");
  t.companies.list.mockReset().mockResolvedValue([]);
  t.companies.findById.mockReset().mockResolvedValue(null);
  t.companies.create
    .mockReset()
    .mockImplementation((_c, _org, values) =>
      Promise.resolve(record(1, { name: values.name, ownerId: values.owner_id ?? null })),
    );
  t.companies.update.mockReset().mockResolvedValue(record(1, { version: 2 }));
});

describe("companies: access", () => {
  it("answers 401 without a token and 404 to a non-member on every route", async () => {
    expect((await api().get(BASE)).status).toBe(401);
    t.membership.findRole.mockResolvedValue(null);
    const calls = [
      () => api().get(BASE),
      () => api().post(BASE).send({ name: "A" }),
      () => api().get(`${BASE}/${COMPANY_ID}`),
      () => api().patch(`${BASE}/${COMPANY_ID}`).send({ expectedVersion: 1, name: "A" }),
      () => api().post(`${BASE}/${COMPANY_ID}/archive`).send({ expectedVersion: 1 }),
      () => api().post(`${BASE}/${COMPANY_ID}/unarchive`).send({ expectedVersion: 1 }),
    ];
    for (const call of calls) expect((await call().set(auth())).status).toBe(404);
    expect(t.companies.list).not.toHaveBeenCalled();
    expect(t.companies.create).not.toHaveBeenCalled();
  });
});

describe("POST companies", () => {
  it("creates with 201, defaults the owner to the caller and normalises the domain", async () => {
    const res = await api()
      .post(BASE)
      .set(auth())
      .send({ name: "  Acme ", domain: "https://www.Acme.com/", phone: "" });
    expect(res.status).toBe(201);
    companySchema.parse(res.body);
    expect(t.companies.create).toHaveBeenCalledTimes(1);
    const [, orgId, values] = t.companies.create.mock.calls[0] ?? [];
    expect(orgId).toBe(ORG_ID);
    expect(values).toEqual({
      name: "Acme",
      domain: "acme.com",
      phone: null,
      owner_id: TEST_USER_ID,
    });
    const log = t.logs.lines().find((line) => line["operation"] === "company.create");
    expect(log).toMatchObject({ organizationId: ORG_ID, userId: TEST_USER_ID });
    expect(log).toHaveProperty("durationMs");
  });

  it("an explicit null owner creates an unowned company", async () => {
    await api().post(BASE).set(auth()).send({ name: "Acme", ownerId: null }).expect(201);
    expect(t.companies.create.mock.calls[0]?.[2]).toMatchObject({ owner_id: null });
  });

  it.each(["organizationId", "id", "version", "createdAt", "expectedVersion"])(
    "rejects %s in the body with 400 and never reaches the repository",
    async (key) => {
      const res = await api()
        .post(BASE)
        .set(auth())
        .send({ name: "Acme", [key]: randomUUID() });
      expect(res.status).toBe(400);
      expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
      expect(t.companies.create).not.toHaveBeenCalled();
    },
  );

  it("returns field messages for a bad body", async () => {
    const res = await api().post(BASE).set(auth()).send({ name: " ", domain: "nope" });
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.errors?.map((e) => [e.path, e.message])).toEqual([
      ["name", "Enter a company name"],
      ["domain", "Enter a domain like acme.com"],
    ]);
  });

  it("maps repository domain errors (domain taken, owner not a member) to 409 and 422", async () => {
    t.companies.create.mockRejectedValueOnce(new DomainError("COMPANY_DOMAIN_TAKEN"));
    const taken = await api().post(BASE).set(auth()).send({ name: "A" });
    expect(taken.status).toBe(409);
    expect(problemDetailsSchema.parse(taken.body).code).toBe("COMPANY_DOMAIN_TAKEN");
    t.companies.create.mockRejectedValueOnce(new DomainError("OWNER_NOT_MEMBER"));
    const owner = await api().post(BASE).set(auth()).send({ name: "A", ownerId: randomUUID() });
    expect(owner.status).toBe(422);
    expect(problemDetailsSchema.parse(owner.body).code).toBe("OWNER_NOT_MEMBER");
  });
});

describe("GET companies/:id", () => {
  it("404s an unknown company and 400s a malformed id", async () => {
    expect((await api().get(`${BASE}/${COMPANY_ID}`).set(auth())).status).toBe(404);
    expect((await api().get(`${BASE}/not-a-uuid`).set(auth())).status).toBe(400);
    expect(t.companies.findById).toHaveBeenCalledWith(expect.anything(), ORG_ID, COMPANY_ID);
  });

  it("returns the company", async () => {
    t.companies.findById.mockResolvedValue(record(1));
    const res = await api().get(`${BASE}/${COMPANY_ID}`).set(auth());
    expect(res.status).toBe(200);
    companySchema.parse(res.body);
  });
});

describe("PATCH companies/:id", () => {
  it("requires expectedVersion and at least one field", async () => {
    expect(
      (await api().patch(`${BASE}/${COMPANY_ID}`).set(auth()).send({ name: "A" })).status,
    ).toBe(400);
    expect(
      (await api().patch(`${BASE}/${COMPANY_ID}`).set(auth()).send({ expectedVersion: 1 })).status,
    ).toBe(400);
    expect(t.companies.update).not.toHaveBeenCalled();
  });

  it("passes only the sent fields plus the expected version to the repository", async () => {
    const res = await api()
      .patch(`${BASE}/${COMPANY_ID}`)
      .set(auth())
      .send({ expectedVersion: 3, industry: "SaaS", phone: null });
    expect(res.status).toBe(200);
    expect(t.companies.update).toHaveBeenCalledWith(expect.anything(), ORG_ID, COMPANY_ID, 3, {
      industry: "SaaS",
      phone: null,
    });
  });

  it("passes VERSION_CONFLICT through as 409", async () => {
    t.companies.update.mockRejectedValue(new DomainError("VERSION_CONFLICT"));
    const res = await api()
      .patch(`${BASE}/${COMPANY_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, name: "A" });
    expect(res.status).toBe(409);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VERSION_CONFLICT");
  });
});

describe("archive / unarchive", () => {
  it("archives with a version-checked update that sets archived_at", async () => {
    t.companies.findById.mockResolvedValue(record(1));
    t.companies.update.mockResolvedValue(
      record(1, { version: 2, archivedAt: "2026-10-16T02:00:00.000Z" }),
    );
    const res = await api()
      .post(`${BASE}/${COMPANY_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expect(res.status).toBe(200);
    const values = t.companies.update.mock.calls[0]?.[4];
    expect(t.companies.update.mock.calls[0]?.[3]).toBe(1);
    expect(values?.archived_at).toEqual(expect.any(String));
  });

  it("is idempotent when already archived: 200, no write", async () => {
    t.companies.findById.mockResolvedValue(
      record(1, { archivedAt: "2026-10-16T02:00:00.000Z", version: 5 }),
    );
    const res = await api()
      .post(`${BASE}/${COMPANY_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expect(res.status).toBe(200);
    expect((res.body as Company).version).toBe(5);
    expect(t.companies.update).not.toHaveBeenCalled();
  });

  it("unarchives by clearing archived_at; an active company is a no-op", async () => {
    t.companies.findById.mockResolvedValue(record(1, { archivedAt: "2026-10-16T02:00:00.000Z" }));
    await api()
      .post(`${BASE}/${COMPANY_ID}/unarchive`)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(t.companies.update.mock.calls[0]?.[4]).toEqual({ archived_at: null });
    t.companies.update.mockClear();
    t.companies.findById.mockResolvedValue(record(1));
    await api()
      .post(`${BASE}/${COMPANY_ID}/unarchive`)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(t.companies.update).not.toHaveBeenCalled();
  });

  it("404s an unknown company", async () => {
    expect(
      (await api().post(`${BASE}/${COMPANY_ID}/archive`).set(auth()).send({ expectedVersion: 1 }))
        .status,
    ).toBe(404);
  });
});

describe("GET companies (list)", () => {
  it("defaults to name asc, 25 per page (asks for 26), active only", async () => {
    await api().get(BASE).set(auth()).expect(200);
    expect(t.companies.list).toHaveBeenCalledWith(expect.anything(), ORG_ID, 26, {
      sort: "name",
      dir: "asc",
      after: undefined,
      ownerId: undefined,
      industry: undefined,
      archived: "active",
      q: undefined,
    });
  });

  it("rejects limit 101 and unknown sorts with 400", async () => {
    expect((await api().get(`${BASE}?limit=101`).set(auth())).status).toBe(400);
    expect((await api().get(`${BASE}?sort=version`).set(auth())).status).toBe(400);
    expect(t.companies.list).not.toHaveBeenCalled();
  });

  it("returns a nextCursor carrying the sort, the last value and the id when more rows exist", async () => {
    t.companies.list.mockResolvedValue([record(1), record(2), record(3)]);
    const res = await api().get(`${BASE}?limit=2&sort=createdAt`).set(auth());
    expect(res.status).toBe(200);
    const page = companyPageSchema.parse(res.body);
    expect(page.items).toHaveLength(2);
    expect(decodeSortedCursor(page.nextCursor ?? "")).toEqual({
      sort: "createdAt",
      dir: "desc",
      value: "2026-10-16T01:00:02.123456+00:00",
      id: record(2).company.id,
    });
  });

  it("has no nextCursor on the last page", async () => {
    t.companies.list.mockResolvedValue([record(1)]);
    const res = await api().get(`${BASE}?limit=2`).set(auth());
    expect(companyPageSchema.parse(res.body).nextCursor).toBeNull();
  });

  it("refuses a cursor minted for another sort or direction (400) and a garbage cursor", async () => {
    const cursor = encodeSortedCursor({
      sort: "name",
      dir: "asc",
      value: "Company 01",
      id: record(1).company.id,
    });
    for (const query of [
      `sort=createdAt&cursor=${cursor}`,
      `dir=desc&cursor=${cursor}`,
      "cursor=%%%",
    ]) {
      const res = await api().get(`${BASE}?${query}`).set(auth());
      expect(res.status, query).toBe(400);
      expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    }
    expect(t.companies.list).not.toHaveBeenCalled();
  });

  it("passes a matching cursor and the filters to the repository", async () => {
    const cursor = encodeSortedCursor({
      sort: "name",
      dir: "asc",
      value: "Company 01",
      id: record(1).company.id,
    });
    const ownerId = randomUUID();
    await api()
      .get(`${BASE}?cursor=${cursor}&ownerId=${ownerId}&industry=SaaS&archived=all&q=%20acme%20`)
      .set(auth())
      .expect(200);
    expect(t.companies.list.mock.calls[0]?.[3]).toEqual({
      sort: "name",
      dir: "asc",
      after: { value: "Company 01", id: record(1).company.id },
      ownerId,
      industry: "SaaS",
      archived: "all",
      q: "acme",
    });
  });
});
