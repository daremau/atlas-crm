import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  companySchema,
  contactPageSchema,
  contactSchema,
  organizationSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Company, Contact } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Runs against local Supabase: real Auth, JWKS, RLS, column grants and the list_contacts RPC.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let rep: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrgId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const url = (id = orgId) => `/api/v1/organizations/${id}/contacts`;
const companiesUrl = (id = orgId) => `/api/v1/organizations/${id}/companies`;

async function createOrg(user: TestUser, name: string): Promise<string> {
  const res = await api()
    .post("/api/v1/organizations")
    .set(bearer(user))
    .send({ name, slug: `ct-${randomUUID().slice(0, 13)}` });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return organizationSchema.parse(res.body).id;
}

async function create(user: TestUser, body: Record<string, unknown>, id = orgId): Promise<Contact> {
  const res = await api().post(url(id)).set(bearer(user)).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return contactSchema.parse(res.body);
}

async function createCompany(user: TestUser, name: string, id = orgId): Promise<Company> {
  const res = await api().post(companiesUrl(id)).set(bearer(user)).send({ name });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return companySchema.parse(res.body);
}

function problemCode(res: request.Response): string {
  return problemDetailsSchema.parse(res.body).code;
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, rep, outsider] = await Promise.all([
    createTestUser({ displayName: "Contacts Owner" }),
    createTestUser({ displayName: "Contacts Rep" }),
    createTestUser({ displayName: "Contacts Outsider" }),
  ]);
  orgId = await createOrg(owner, "Contacts Int");
  otherOrgId = await createOrg(outsider, "Contacts Other");
  await adminAddMember(orgId, rep.id, "SALES_REP");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("contacts CRUD", () => {
  it("creates, reads, updates and archives through the whole stack", async () => {
    const company = await createCompany(owner, "Acme CRUD");
    const created = await create(owner, {
      firstName: "  Ann ",
      lastName: "Lee",
      email: " Ann.Crud@Acme.com ",
      jobTitle: "CTO",
      companyId: company.id,
    });
    expect(created).toMatchObject({
      firstName: "Ann",
      lastName: "Lee",
      fullName: "Ann Lee",
      email: "Ann.Crud@Acme.com",
      ownerId: owner.id,
      companyId: company.id,
      company: { id: company.id, name: "Acme CRUD", archived: false },
      version: 1,
      archivedAt: null,
    });

    const read = await api().get(`${url()}/${created.id}`).set(bearer(rep));
    expect(read.status).toBe(200);
    expect(contactSchema.parse(read.body)).toEqual(created);

    const updated = await api()
      .patch(`${url()}/${created.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, phone: "+1 555 0100", jobTitle: null, firstName: "Anna" });
    expect(updated.status).toBe(200);
    expect(contactSchema.parse(updated.body)).toMatchObject({
      phone: "+1 555 0100",
      jobTitle: null,
      fullName: "Anna Lee",
      version: 2,
    });

    // Unlinking the company, and linking an archived company (allowed; flagged in the response).
    const unlinked = await api()
      .patch(`${url()}/${created.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 2, companyId: null });
    expect(contactSchema.parse(unlinked.body)).toMatchObject({ companyId: null, company: null });
    await api()
      .post(`${companiesUrl()}/${company.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 })
      .expect(200);
    const relinked = await api()
      .patch(`${url()}/${created.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 3, companyId: company.id });
    expect(relinked.status).toBe(200);
    expect(contactSchema.parse(relinked.body).company).toEqual({
      id: company.id,
      name: "Acme CRUD",
      archived: true,
    });

    const archived = await api()
      .post(`${url()}/${created.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 4 });
    expect(archived.status).toBe(200);
    expect(contactSchema.parse(archived.body)).toMatchObject({ version: 5 });
    expect(contactSchema.parse(archived.body).archivedAt).not.toBeNull();

    const again = await api()
      .post(`${url()}/${created.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 });
    expect(contactSchema.parse(again.body).version).toBe(5);

    const restored = await api()
      .post(`${url()}/${created.id}/unarchive`)
      .set(bearer(owner))
      .send({ expectedVersion: 5 });
    expect(contactSchema.parse(restored.body)).toMatchObject({ archivedAt: null, version: 6 });
  });

  it("deleting a linked company (admin) unlinks its contacts", async () => {
    const company = await createCompany(owner, "Doomed Co");
    const contact = await create(owner, { firstName: "Linked", companyId: company.id });
    const del = await getAdminClient().from("companies").delete().eq("id", company.id);
    expect(del.error).toBeNull();
    const read = contactSchema.parse(
      (await api().get(`${url()}/${contact.id}`).set(bearer(owner))).body,
    );
    expect(read).toMatchObject({ companyId: null, company: null });
  });

  it("lets the caller choose another member as owner, or none; 422 for a non-member", async () => {
    expect((await create(owner, { firstName: "Rep owned", ownerId: rep.id })).ownerId).toBe(rep.id);
    expect((await create(owner, { firstName: "Nobody", ownerId: null })).ownerId).toBeNull();
    const res = await api()
      .post(url())
      .set(bearer(owner))
      .send({ firstName: "Bad owner", ownerId: outsider.id });
    expect(res.status).toBe(422);
    expect(problemCode(res)).toBe("OWNER_NOT_MEMBER");
  });

  it("422 COMPANY_NOT_FOUND is identical for another org's company and a random uuid", async () => {
    const foreign = await createCompany(outsider, "Foreign Co", otherOrgId);
    const bodies: unknown[] = [];
    for (const companyId of [foreign.id, randomUUID()]) {
      const res = await api().post(url()).set(bearer(owner)).send({ firstName: "X", companyId });
      expect(res.status).toBe(422);
      expect(problemCode(res)).toBe("COMPANY_NOT_FOUND");
      const body = problemDetailsSchema.parse(res.body);
      // requestId differs per request; everything else must match exactly.
      bodies.push({ ...body, requestId: undefined });
    }
    expect(bodies[0]).toEqual(bodies[1]);
    const patch = await api()
      .patch(`${url()}/${(await create(owner, { firstName: "Patchy" })).id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, companyId: foreign.id });
    expect(patch.status).toBe(422);
    expect(problemCode(patch)).toBe("COMPANY_NOT_FOUND");
  });
});

describe("email deduplication (D-048)", () => {
  it("409 CONTACT_EMAIL_TAKEN for an active duplicate, case-insensitively", async () => {
    await create(owner, { firstName: "Dup A", email: "Ann@Dup-X.com" });
    const clash = await api()
      .post(url())
      .set(bearer(owner))
      .send({ firstName: "Dup B", email: "ann@dup-x.com" });
    expect(clash.status).toBe(409);
    expect(problemCode(clash)).toBe("CONTACT_EMAIL_TAKEN");
    const body = problemDetailsSchema.parse(clash.body);
    expect(body.errors?.[0]?.path).toBe("email");
  });

  it("an archived duplicate frees the email; unarchiving into the clash is 409", async () => {
    const first = await create(owner, { firstName: "Arch A", email: "arch@dup-y.com" });
    await api()
      .post(`${url()}/${first.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 })
      .expect(200);
    await create(owner, { firstName: "Arch B", email: "ARCH@dup-y.com" });
    const unarchive = await api()
      .post(`${url()}/${first.id}/unarchive`)
      .set(bearer(owner))
      .send({ expectedVersion: 2 });
    expect(unarchive.status).toBe(409);
    expect(problemCode(unarchive)).toBe("CONTACT_EMAIL_TAKEN");
  });

  it("allows the same email in two organizations and several contacts without an email", async () => {
    await create(owner, { firstName: "Shared 1", email: "shared@dup-z.com" });
    await create(outsider, { firstName: "Shared 2", email: "shared@dup-z.com" }, otherOrgId);
    await create(owner, { firstName: "No mail 1" });
    await create(owner, { firstName: "No mail 2" });
  });
});

describe("validation and mass assignment", () => {
  it("returns Problem Details with field messages", async () => {
    const res = await api()
      .post(url())
      .set(bearer(owner))
      .send({ firstName: "", email: "nope", phone: "1" });
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe("VALIDATION_FAILED");
    expect(problem.errors?.map((e) => e.path).sort()).toEqual(["email", "firstName", "phone"]);
  });

  it.each([
    { normalizedEmail: "x@y.zz" },
    { fullName: "Hacked" },
    { organizationId: randomUUID() },
    { version: 99 },
    { id: randomUUID() },
  ])("rejects server-owned field %j on create and update with 400", async (extra) => {
    const create400 = await api()
      .post(url())
      .set(bearer(owner))
      .send({ firstName: "Mass", ...extra });
    expect(create400.status).toBe(400);
    expect(problemCode(create400)).toBe("VALIDATION_FAILED");
    const contact = await create(owner, { firstName: `Untouched ${randomUUID().slice(0, 8)}` });
    const patch400 = await api()
      .patch(`${url()}/${contact.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, firstName: "Changed", ...extra });
    expect(patch400.status).toBe(400);
    const read = await api().get(`${url()}/${contact.id}`).set(bearer(owner));
    expect(contactSchema.parse(read.body)).toEqual(contact);
  });

  it("refuses clearing the last name when it is the only one (database check, 400)", async () => {
    const contact = await create(owner, { lastName: `Only-${randomUUID().slice(0, 8)}` });
    const res = await api()
      .patch(`${url()}/${contact.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, lastName: null });
    expect(res.status).toBe(400);
    expect(problemCode(res)).toBe("VALIDATION_FAILED");
  });

  it("400s a malformed contact id", async () => {
    expect((await api().get(`${url()}/nope`).set(bearer(owner))).status).toBe(400);
  });
});

describe("optimistic concurrency (D-044)", () => {
  it("two PATCHes with the same expectedVersion: one 200, one 409 VERSION_CONFLICT", async () => {
    const contact = await create(owner, { firstName: "Race" });
    const [a, b] = await Promise.all([
      api()
        .patch(`${url()}/${contact.id}`)
        .set(bearer(owner))
        .send({ expectedVersion: 1, firstName: "Race A" }),
      api()
        .patch(`${url()}/${contact.id}`)
        .set(bearer(rep))
        .send({ expectedVersion: 1, firstName: "Race B" }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    const winner = a.status === 200 ? a : b;
    expect(problemCode(loser)).toBe("VERSION_CONFLICT");
    const final = contactSchema.parse(
      (await api().get(`${url()}/${contact.id}`).set(bearer(owner))).body,
    );
    expect(final.version).toBe(2);
    expect(final.firstName).toBe(contactSchema.parse(winner.body).firstName);
  });
});

describe("listing", () => {
  // A dedicated organization so counts and orderings are exact.
  let listOrg: string;
  let acme: Company;
  const seeded: Contact[] = [];

  beforeAll(async () => {
    listOrg = await createOrg(owner, "Contacts List");
    await adminAddMember(listOrg, rep.id, "SALES_REP");
    acme = await createCompany(owner, "Acme List", listOrg);
    const people: [string, string | null, string | null][] = [
      ["Delta", "Dee", "delta@list.example"],
      ["alpha", null, "Alpha.Person@list.example"],
      ["Charlie", "Brown", null],
      ["Bravo", "Zed", null],
      ["Echo", null, null],
    ];
    for (const [index, [firstName, lastName, email]] of people.entries()) {
      seeded.push(
        await create(
          owner,
          {
            firstName,
            ...(lastName === null ? {} : { lastName }),
            ...(email === null ? {} : { email }),
            ...(index % 2 === 0 ? { companyId: acme.id } : {}),
            ...(index === 4 ? { ownerId: rep.id } : {}),
          },
          listOrg,
        ),
      );
    }
    await create(owner, { firstName: "100% Real" }, listOrg);
    await create(owner, { firstName: "A_B", lastName: "Holdings" }, listOrg);
    await create(owner, { firstName: "AxB", lastName: "Holdings" }, listOrg);
    const old = seeded[0];
    if (old === undefined) throw new Error("no seed");
    await api()
      .post(`${url(listOrg)}/${old.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 })
      .expect(200);
  });

  async function walk(query: string): Promise<Contact[]> {
    const all: Contact[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page += 1) {
      const suffix: string = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
      const res = await api()
        .get(`${url(listOrg)}?limit=2&${query}${suffix}`)
        .set(bearer(owner));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const parsed = contactPageSchema.parse(res.body);
      all.push(...parsed.items);
      cursor = parsed.nextCursor;
      if (cursor === null) return all;
    }
    throw new Error("pagination did not terminate");
  }

  it("excludes archived contacts by default and pages every row exactly once per sort", async () => {
    const defaults = await walk("");
    expect(defaults).toHaveLength(7);
    expect(defaults.map((c) => c.fullName)).not.toContain("Delta Dee");
    for (const sort of ["name", "createdAt", "updatedAt"] as const) {
      const asc = await walk(`sort=${sort}&dir=asc`);
      const desc = await walk(`sort=${sort}&dir=desc`);
      expect(new Set(asc.map((c) => c.id)).size, `${sort} asc has no repeats or gaps`).toBe(7);
      expect(
        desc.map((c) => c.id),
        `${sort} desc`,
      ).toEqual(asc.map((c) => c.id).reverse());
    }
  });

  it("filters by archived state, company, owner and q (name or email)", async () => {
    const get = async (query: string) => {
      const res = await api()
        .get(`${url(listOrg)}?${query}`)
        .set(bearer(owner));
      expect(res.status).toBe(200);
      return contactPageSchema.parse(res.body).items.map((c) => c.fullName);
    };
    expect(await get("archived=archived")).toEqual(["Delta Dee"]);
    expect(await get("archived=all&limit=100")).toHaveLength(8);
    // Active contacts linked to Acme: seeded indexes 0 (archived), 2 and 4.
    expect((await get(`companyId=${acme.id}&limit=100`)).sort()).toEqual(["Charlie Brown", "Echo"]);
    expect(await get(`ownerId=${rep.id}&limit=100`)).toEqual(["Echo"]);
    expect(await get("q=%25")).toEqual(["100% Real"]);
    expect(await get("q=_")).toEqual(["A_B Holdings"]);
    expect(await get("q=CHARL")).toEqual(["Charlie Brown"]);
    expect(await get("q=ALPHA.person")).toEqual(["alpha"]);
    expect(await get("q=list.example")).toEqual(["alpha"]);
    expect(await get("q=%20%20")).toHaveLength(7);
  });

  it("includes the company in list items and rejects bad queries with 400", async () => {
    const res = await api()
      .get(`${url(listOrg)}?companyId=${acme.id}&limit=100`)
      .set(bearer(owner));
    for (const item of contactPageSchema.parse(res.body).items) {
      expect(item.company).toEqual({ id: acme.id, name: "Acme List", archived: false });
    }
    expect(
      (
        await api()
          .get(`${url(listOrg)}?limit=101`)
          .set(bearer(owner))
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .get(`${url(listOrg)}?companyId=x`)
          .set(bearer(owner))
      ).status,
    ).toBe(400);
    const first = await api()
      .get(`${url(listOrg)}?limit=1`)
      .set(bearer(owner));
    const cursor = contactPageSchema.parse(first.body).nextCursor ?? "";
    expect(cursor).not.toBe("");
    const wrong = await api()
      .get(`${url(listOrg)}?sort=createdAt&cursor=${encodeURIComponent(cursor)}`)
      .set(bearer(owner));
    expect(wrong.status).toBe(400);
  });

  it("an outsider gets 404 on every contacts route of this organization", async () => {
    const id = seeded[1]?.id ?? randomUUID();
    const calls = [
      () => api().get(url(listOrg)),
      () => api().post(url(listOrg)).send({ firstName: "x" }),
      () => api().get(`${url(listOrg)}/${id}`),
      () =>
        api()
          .patch(`${url(listOrg)}/${id}`)
          .send({ expectedVersion: 1, firstName: "x" }),
      () =>
        api()
          .post(`${url(listOrg)}/${id}/archive`)
          .send({ expectedVersion: 1 }),
      () =>
        api()
          .post(`${url(listOrg)}/${id}/unarchive`)
          .send({ expectedVersion: 1 }),
    ];
    for (const call of calls) {
      const res = await call().set(bearer(outsider));
      expect(res.status).toBe(404);
      expect(problemCode(res)).toBe("NOT_FOUND");
    }
    const { count } = await getAdminClient()
      .from("contacts")
      .select("*", { count: "exact", head: true })
      .eq("organization_id", listOrg)
      .eq("first_name", "x");
    expect(count).toBe(0);
  });

  it("a contact id from another organization is a 404 under this organization's route", async () => {
    const foreign = await create(outsider, { firstName: "Foreign" }, otherOrgId);
    expect(
      (
        await api()
          .get(`${url(listOrg)}/${foreign.id}`)
          .set(bearer(owner))
      ).status,
    ).toBe(404);
    const patch = await api()
      .patch(`${url(listOrg)}/${foreign.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, firstName: "Stolen" });
    expect(patch.status).toBe(404);
    const row = await getAdminClient()
      .from("contacts")
      .select("first_name, version")
      .eq("id", foreign.id)
      .single();
    expect(row.data).toEqual({ first_name: "Foreign", version: 1 });
  });
});
