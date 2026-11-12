import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { contactPageSchema, contactSchema, problemDetailsSchema } from "@atlas/contracts";
import type { Contact } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken, TEST_USER_ID } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeSortedCursor, encodeSortedCursor } from "../common/pagination/cursor.js";
import type { ContactRecord } from "./contacts.repository.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const CONTACT_ID = "22222222-2222-4222-8222-222222222222";
const BASE = `/api/v1/organizations/${ORG_ID}/contacts`;

function record(n: number, overrides: Partial<Contact> = {}): ContactRecord {
  const stamp = `2026-10-16T01:00:0${String(n)}.123456+00:00`;
  return {
    contact: {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      companyId: null,
      company: null,
      ownerId: null,
      firstName: "Contact",
      lastName: String(n).padStart(2, "0"),
      fullName: `Contact ${String(n).padStart(2, "0")}`,
      email: null,
      phone: null,
      jobTitle: null,
      notes: null,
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
  t.contacts.list.mockReset().mockResolvedValue([]);
  t.contacts.findById.mockReset().mockResolvedValue(null);
  t.contacts.create
    .mockReset()
    .mockImplementation((_c, _org, values) =>
      Promise.resolve(record(1, { ownerId: values.owner_id ?? null })),
    );
  t.contacts.update.mockReset().mockResolvedValue(record(1, { version: 2 }));
});

describe("contacts: access", () => {
  it("answers 401 without a token and 404 to a non-member on every route", async () => {
    expect((await api().get(BASE)).status).toBe(401);
    t.membership.findRole.mockResolvedValue(null);
    const calls = [
      () => api().get(BASE),
      () => api().post(BASE).send({ name: "A" }),
      () => api().get(`${BASE}/${CONTACT_ID}`),
      () => api().patch(`${BASE}/${CONTACT_ID}`).send({ expectedVersion: 1, name: "A" }),
      () => api().post(`${BASE}/${CONTACT_ID}/archive`).send({ expectedVersion: 1 }),
      () => api().post(`${BASE}/${CONTACT_ID}/unarchive`).send({ expectedVersion: 1 }),
    ];
    for (const call of calls) expect((await call().set(auth())).status).toBe(404);
    expect(t.contacts.list).not.toHaveBeenCalled();
    expect(t.contacts.create).not.toHaveBeenCalled();
  });
});

describe("POST contacts", () => {
  it("creates with 201, defaults the owner to the caller and keeps the email's casing", async () => {
    const res = await api()
      .post(BASE)
      .set(auth())
      .send({ firstName: "  Ann ", email: " Ann@Acme.COM ", phone: "" });
    expect(res.status).toBe(201);
    contactSchema.parse(res.body);
    expect(t.contacts.create).toHaveBeenCalledTimes(1);
    const [, orgId, values] = t.contacts.create.mock.calls[0] ?? [];
    expect(orgId).toBe(ORG_ID);
    expect(values).toEqual({
      first_name: "Ann",
      email: "Ann@Acme.COM",
      phone: null,
      owner_id: TEST_USER_ID,
    });
    const log = t.logs.lines().find((line) => line["operation"] === "contact.create");
    expect(log).toMatchObject({ organizationId: ORG_ID, userId: TEST_USER_ID });
    expect(log).toHaveProperty("durationMs");
  });

  it("an explicit null owner creates an unowned contact", async () => {
    await api().post(BASE).set(auth()).send({ firstName: "Ann", ownerId: null }).expect(201);
    expect(t.contacts.create.mock.calls[0]?.[2]).toMatchObject({ owner_id: null });
  });

  it.each([
    "organizationId",
    "id",
    "version",
    "createdAt",
    "expectedVersion",
    "normalizedEmail",
    "fullName",
  ])("rejects %s in the body with 400 and never reaches the repository", async (key) => {
    const res = await api()
      .post(BASE)
      .set(auth())
      .send({ firstName: "Ann", [key]: randomUUID() });
    expect(res.status).toBe(400);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    expect(t.contacts.create).not.toHaveBeenCalled();
  });

  it("returns field messages for a bad body", async () => {
    const res = await api()
      .post(BASE)
      .set(auth())
      .send({ firstName: " ", email: "nope", companyId: "x" });
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.errors?.map((e) => [e.path, e.message])).toEqual([
      ["companyId", "Choose a valid company"],
      ["email", "Enter a valid email address"],
      ["firstName", "Enter a first or last name"],
    ]);
  });

  it("maps repository domain errors (email taken, company missing, owner not a member)", async () => {
    t.contacts.create.mockRejectedValueOnce(new DomainError("CONTACT_EMAIL_TAKEN"));
    const taken = await api().post(BASE).set(auth()).send({ firstName: "A" });
    expect(taken.status).toBe(409);
    expect(problemDetailsSchema.parse(taken.body).code).toBe("CONTACT_EMAIL_TAKEN");
    t.contacts.create.mockRejectedValueOnce(new DomainError("COMPANY_NOT_FOUND"));
    const missing = await api()
      .post(BASE)
      .set(auth())
      .send({ firstName: "A", companyId: randomUUID() });
    expect(missing.status).toBe(422);
    expect(problemDetailsSchema.parse(missing.body).code).toBe("COMPANY_NOT_FOUND");
    t.contacts.create.mockRejectedValueOnce(new DomainError("OWNER_NOT_MEMBER"));
    const owner = await api()
      .post(BASE)
      .set(auth())
      .send({ firstName: "A", ownerId: randomUUID() });
    expect(owner.status).toBe(422);
    expect(problemDetailsSchema.parse(owner.body).code).toBe("OWNER_NOT_MEMBER");
  });
});

describe("GET contacts/:id", () => {
  it("404s an unknown contact and 400s a malformed id", async () => {
    expect((await api().get(`${BASE}/${CONTACT_ID}`).set(auth())).status).toBe(404);
    expect((await api().get(`${BASE}/not-a-uuid`).set(auth())).status).toBe(400);
    expect(t.contacts.findById).toHaveBeenCalledWith(expect.anything(), ORG_ID, CONTACT_ID);
  });

  it("returns the contact", async () => {
    t.contacts.findById.mockResolvedValue(record(1));
    const res = await api().get(`${BASE}/${CONTACT_ID}`).set(auth());
    expect(res.status).toBe(200);
    contactSchema.parse(res.body);
  });
});

describe("PATCH contacts/:id", () => {
  it("requires expectedVersion and at least one field", async () => {
    expect(
      (await api().patch(`${BASE}/${CONTACT_ID}`).set(auth()).send({ firstName: "A" })).status,
    ).toBe(400);
    expect(
      (await api().patch(`${BASE}/${CONTACT_ID}`).set(auth()).send({ expectedVersion: 1 })).status,
    ).toBe(400);
    expect(t.contacts.update).not.toHaveBeenCalled();
  });

  it("passes only the sent fields plus the expected version to the repository", async () => {
    const res = await api()
      .patch(`${BASE}/${CONTACT_ID}`)
      .set(auth())
      .send({ expectedVersion: 3, jobTitle: "CTO", phone: null });
    expect(res.status).toBe(200);
    expect(t.contacts.update).toHaveBeenCalledWith(expect.anything(), ORG_ID, CONTACT_ID, 3, {
      job_title: "CTO",
      phone: null,
    });
  });

  it("maps link fields to their columns", async () => {
    const res = await api().patch(`${BASE}/${CONTACT_ID}`).set(auth()).send({
      expectedVersion: 3,
      companyId: "11111111-1111-4111-8111-111111111111",
      ownerId: "22222222-2222-4222-8222-222222222222",
    });
    expect(res.status).toBe(200);
    expect(t.contacts.update).toHaveBeenCalledWith(expect.anything(), ORG_ID, CONTACT_ID, 3, {
      company_id: "11111111-1111-4111-8111-111111111111",
      owner_id: "22222222-2222-4222-8222-222222222222",
    });
  });

  it("passes VERSION_CONFLICT through as 409", async () => {
    t.contacts.update.mockRejectedValue(new DomainError("VERSION_CONFLICT"));
    const res = await api()
      .patch(`${BASE}/${CONTACT_ID}`)
      .set(auth())
      .send({ expectedVersion: 1, firstName: "A" });
    expect(res.status).toBe(409);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VERSION_CONFLICT");
  });
});

describe("archive / unarchive", () => {
  it("archives with a version-checked update that sets archived_at", async () => {
    t.contacts.findById.mockResolvedValue(record(1));
    t.contacts.update.mockResolvedValue(
      record(1, { version: 2, archivedAt: "2026-10-16T02:00:00.000Z" }),
    );
    const res = await api()
      .post(`${BASE}/${CONTACT_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expect(res.status).toBe(200);
    const values = t.contacts.update.mock.calls[0]?.[4];
    expect(t.contacts.update.mock.calls[0]?.[3]).toBe(1);
    expect(values?.archived_at).toEqual(expect.any(String));
  });

  it("is idempotent when already archived: 200, no write", async () => {
    t.contacts.findById.mockResolvedValue(
      record(1, { archivedAt: "2026-10-16T02:00:00.000Z", version: 5 }),
    );
    const res = await api()
      .post(`${BASE}/${CONTACT_ID}/archive`)
      .set(auth())
      .send({ expectedVersion: 1 });
    expect(res.status).toBe(200);
    expect((res.body as Contact).version).toBe(5);
    expect(t.contacts.update).not.toHaveBeenCalled();
  });

  it("unarchives by clearing archived_at; an active contact is a no-op", async () => {
    t.contacts.findById.mockResolvedValue(record(1, { archivedAt: "2026-10-16T02:00:00.000Z" }));
    await api()
      .post(`${BASE}/${CONTACT_ID}/unarchive`)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(t.contacts.update.mock.calls[0]?.[4]).toEqual({ archived_at: null });
    t.contacts.update.mockClear();
    t.contacts.findById.mockResolvedValue(record(1));
    await api()
      .post(`${BASE}/${CONTACT_ID}/unarchive`)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(t.contacts.update).not.toHaveBeenCalled();
  });

  it("404s an unknown contact", async () => {
    expect(
      (await api().post(`${BASE}/${CONTACT_ID}/archive`).set(auth()).send({ expectedVersion: 1 }))
        .status,
    ).toBe(404);
  });
});

describe("GET contacts (list)", () => {
  it("defaults to name asc, 25 per page (asks for 26), active only", async () => {
    await api().get(BASE).set(auth()).expect(200);
    expect(t.contacts.list).toHaveBeenCalledWith(expect.anything(), ORG_ID, 26, {
      sort: "name",
      dir: "asc",
      after: undefined,
      companyId: undefined,
      ownerId: undefined,
      archived: "active",
      q: undefined,
    });
  });

  it("rejects limit 101 and unknown sorts with 400", async () => {
    expect((await api().get(`${BASE}?limit=101`).set(auth())).status).toBe(400);
    expect((await api().get(`${BASE}?sort=email`).set(auth())).status).toBe(400);
    expect(t.contacts.list).not.toHaveBeenCalled();
  });

  it("returns a nextCursor carrying the sort, the last value and the id when more rows exist", async () => {
    t.contacts.list.mockResolvedValue([record(1), record(2), record(3)]);
    const res = await api().get(`${BASE}?limit=2&sort=createdAt`).set(auth());
    expect(res.status).toBe(200);
    const page = contactPageSchema.parse(res.body);
    expect(page.items).toHaveLength(2);
    expect(decodeSortedCursor(page.nextCursor ?? "")).toEqual({
      sort: "createdAt",
      dir: "desc",
      value: "2026-10-16T01:00:02.123456+00:00",
      id: record(2).contact.id,
    });
  });

  it("has no nextCursor on the last page", async () => {
    t.contacts.list.mockResolvedValue([record(1)]);
    const res = await api().get(`${BASE}?limit=2`).set(auth());
    expect(contactPageSchema.parse(res.body).nextCursor).toBeNull();
  });

  it("mints the name cursor from the contact's full name under the default sort", async () => {
    t.contacts.list.mockResolvedValue([record(1), record(2), record(3)]);
    const res = await api().get(`${BASE}?limit=2`).set(auth());
    expect(decodeSortedCursor(contactPageSchema.parse(res.body).nextCursor ?? "")).toEqual({
      sort: "name",
      dir: "asc",
      value: "Contact 02",
      id: record(2).contact.id,
    });
  });

  it("refuses a cursor minted for another sort or direction (400) and a garbage cursor", async () => {
    const cursor = encodeSortedCursor({
      sort: "name",
      dir: "asc",
      value: "Contact 01",
      id: record(1).contact.id,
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
    expect(t.contacts.list).not.toHaveBeenCalled();
  });

  it("passes a matching cursor and the filters to the repository", async () => {
    const cursor = encodeSortedCursor({
      sort: "name",
      dir: "asc",
      value: "Contact 01",
      id: record(1).contact.id,
    });
    const ownerId = randomUUID();
    const companyId = randomUUID();
    await api()
      .get(
        `${BASE}?cursor=${cursor}&ownerId=${ownerId}&companyId=${companyId}&archived=all&q=%20acme%20`,
      )
      .set(auth())
      .expect(200);
    expect(t.contacts.list.mock.calls[0]?.[3]).toEqual({
      sort: "name",
      dir: "asc",
      after: { value: "Contact 01", id: record(1).contact.id },
      companyId,
      ownerId,
      archived: "all",
      q: "acme",
    });
  });
});
