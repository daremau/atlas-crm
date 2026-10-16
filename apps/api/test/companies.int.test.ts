import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  companyPageSchema,
  companySchema,
  organizationSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Company } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Runs against local Supabase: real Auth, JWKS, RLS, column grants and the list_companies RPC.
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
const url = (id = orgId) => `/api/v1/organizations/${id}/companies`;

async function createOrg(user: TestUser, name: string): Promise<string> {
  const res = await api()
    .post("/api/v1/organizations")
    .set(bearer(user))
    .send({ name, slug: `co-${randomUUID().slice(0, 13)}` });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return organizationSchema.parse(res.body).id;
}

async function create(user: TestUser, body: Record<string, unknown>, id = orgId): Promise<Company> {
  const res = await api().post(url(id)).set(bearer(user)).send(body);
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
    createTestUser({ displayName: "Companies Owner" }),
    createTestUser({ displayName: "Companies Rep" }),
    createTestUser({ displayName: "Companies Outsider" }),
  ]);
  orgId = await createOrg(owner, "Companies Int");
  otherOrgId = await createOrg(outsider, "Companies Other");
  await adminAddMember(orgId, rep.id, "SALES_REP");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("companies CRUD", () => {
  it("creates, reads, updates and archives through the whole stack", async () => {
    const created = await create(owner, {
      name: "  Acme Inc ",
      domain: "https://www.Acme-Crud.com/",
      website: "https://acme-crud.com",
      industry: "Software",
    });
    expect(created).toMatchObject({
      name: "Acme Inc",
      domain: "acme-crud.com",
      ownerId: owner.id,
      version: 1,
      archivedAt: null,
    });

    const read = await api().get(`${url()}/${created.id}`).set(bearer(rep));
    expect(read.status).toBe(200);
    expect(companySchema.parse(read.body)).toEqual(created);

    const updated = await api()
      .patch(`${url()}/${created.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, phone: "+1 555 0100", industry: null });
    expect(updated.status).toBe(200);
    expect(companySchema.parse(updated.body)).toMatchObject({
      phone: "+1 555 0100",
      industry: null,
      name: "Acme Inc",
      version: 2,
    });
    expect(new Date(companySchema.parse(updated.body).updatedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(created.updatedAt).getTime(),
    );

    const archived = await api()
      .post(`${url()}/${created.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 2 });
    expect(archived.status).toBe(200);
    const archivedCompany = companySchema.parse(archived.body);
    expect(archivedCompany.archivedAt).not.toBeNull();
    expect(archivedCompany.version).toBe(3);

    // Archiving again is an idempotent no-op: same record, version unchanged.
    const again = await api()
      .post(`${url()}/${created.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 });
    expect(again.status).toBe(200);
    expect(companySchema.parse(again.body).version).toBe(3);

    const restored = await api()
      .post(`${url()}/${created.id}/unarchive`)
      .set(bearer(owner))
      .send({ expectedVersion: 3 });
    expect(restored.status).toBe(200);
    expect(companySchema.parse(restored.body)).toMatchObject({ archivedAt: null, version: 4 });
  });

  it("lets the caller choose another member as owner, or none", async () => {
    const byRep = await create(owner, { name: "Rep owned", ownerId: rep.id });
    expect(byRep.ownerId).toBe(rep.id);
    const unowned = await create(owner, { name: "Nobody owned", ownerId: null });
    expect(unowned.ownerId).toBeNull();
  });

  it("422 OWNER_NOT_MEMBER when the owner is not a member of this organization", async () => {
    const res = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "Bad owner", ownerId: outsider.id });
    expect(res.status).toBe(422);
    expect(problemCode(res)).toBe("OWNER_NOT_MEMBER");
    const patch = await api()
      .patch(`${url()}/${(await create(owner, { name: "Owner patch" })).id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, ownerId: outsider.id });
    expect(patch.status).toBe(422);
  });

  it("409 COMPANY_DOMAIN_TAKEN for an active duplicate; an archived one frees the domain", async () => {
    const first = await create(owner, { name: "Dom A", domain: "dupe-domain.com" });
    const clash = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "Dom B", domain: "WWW.Dupe-Domain.com" });
    expect(clash.status).toBe(409);
    expect(problemCode(clash)).toBe("COMPANY_DOMAIN_TAKEN");

    await api()
      .post(`${url()}/${first.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 })
      .expect(200);
    const second = await create(owner, { name: "Dom B", domain: "dupe-domain.com" });
    // ...and now the archived one cannot come back while the domain is taken.
    const unarchive = await api()
      .post(`${url()}/${first.id}/unarchive`)
      .set(bearer(owner))
      .send({ expectedVersion: 2 });
    expect(unarchive.status).toBe(409);
    expect(problemCode(unarchive)).toBe("COMPANY_DOMAIN_TAKEN");
    expect(second.domain).toBe("dupe-domain.com");
  });

  it("allows the same domain in two organizations", async () => {
    await create(owner, { name: "Shared dom 1", domain: "shared-domain.com" });
    await create(outsider, { name: "Shared dom 2", domain: "shared-domain.com" }, otherOrgId);
  });
});

describe("validation and mass assignment", () => {
  it("returns Problem Details with field messages", async () => {
    const res = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "", website: "ftp://x.com", phone: "1" });
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe("VALIDATION_FAILED");
    expect(problem.errors?.map((e) => e.path).sort()).toEqual(["name", "phone", "website"]);
  });

  it.each([
    { organizationId: randomUUID() },
    { id: randomUUID() },
    { version: 99 },
    { createdAt: "2020-01-01T00:00:00Z" },
  ])("rejects server-owned field %j on create with 400", async (extra) => {
    const res = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "Mass assign", ...extra });
    expect(res.status).toBe(400);
    expect(problemCode(res)).toBe("VALIDATION_FAILED");
  });

  it("rejects server-owned fields on update and leaves the record untouched", async () => {
    const company = await create(owner, { name: "Untouched" });
    for (const extra of [{ organizationId: otherOrgId }, { version: 50 }, { id: randomUUID() }]) {
      const res = await api()
        .patch(`${url()}/${company.id}`)
        .set(bearer(owner))
        .send({ expectedVersion: 1, name: "Changed", ...extra });
      expect(res.status).toBe(400);
    }
    const read = await api().get(`${url()}/${company.id}`).set(bearer(owner));
    expect(companySchema.parse(read.body)).toEqual(company);
  });

  it("400s a malformed company id and an organization id", async () => {
    expect((await api().get(`${url()}/nope`).set(bearer(owner))).status).toBe(400);
    expect((await api().get(url("not-a-uuid")).set(bearer(owner))).status).toBe(400);
  });
});

describe("optimistic concurrency (D-044)", () => {
  it("two PATCHes with the same expectedVersion: one 200, one 409 VERSION_CONFLICT", async () => {
    const company = await create(owner, { name: "Race" });
    const [a, b] = await Promise.all([
      api()
        .patch(`${url()}/${company.id}`)
        .set(bearer(owner))
        .send({ expectedVersion: 1, name: "Race A" }),
      api()
        .patch(`${url()}/${company.id}`)
        .set(bearer(rep))
        .send({ expectedVersion: 1, name: "Race B" }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    const winner = a.status === 200 ? a : b;
    expect(problemCode(loser)).toBe("VERSION_CONFLICT");

    const final = await api().get(`${url()}/${company.id}`).set(bearer(owner));
    const finalCompany = companySchema.parse(final.body);
    expect(finalCompany.version).toBe(2);
    expect(finalCompany.name).toBe(companySchema.parse(winner.body).name);
  });

  it("a stale expectedVersion is 409 and changes nothing; the current one succeeds", async () => {
    const company = await create(owner, { name: "Stale" });
    await api()
      .patch(`${url()}/${company.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, name: "Stale 2" })
      .expect(200);
    const stale = await api()
      .patch(`${url()}/${company.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, name: "Stale 3" });
    expect(stale.status).toBe(409);
    const staleArchive = await api()
      .post(`${url()}/${company.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 });
    expect(staleArchive.status).toBe(409);
    const read = companySchema.parse(
      (await api().get(`${url()}/${company.id}`).set(bearer(owner))).body,
    );
    expect(read).toMatchObject({ name: "Stale 2", version: 2, archivedAt: null });
    await api()
      .patch(`${url()}/${company.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 2, name: "Stale 3" })
      .expect(200);
  });
});

describe("listing", () => {
  // A dedicated organization so counts and orderings are exact.
  let listOrg: string;
  const seeded: Company[] = [];

  beforeAll(async () => {
    listOrg = await createOrg(owner, "Companies List");
    const names = ["Delta", "alpha", "Charlie", "Bravo", "Echo"];
    for (const [index, name] of names.entries()) {
      seeded.push(
        await create(
          owner,
          {
            name,
            industry: index % 2 === 0 ? "Retail" : "Software",
            ...(index === 4 ? { ownerId: null } : {}),
          },
          listOrg,
        ),
      );
    }
    // 50% _ literal search targets
    await create(owner, { name: "100% Real" }, listOrg);
    await create(owner, { name: "A_B Holdings" }, listOrg);
    await create(owner, { name: "AxB Holdings" }, listOrg);
    const old = seeded[0];
    if (old === undefined) throw new Error("no seed");
    await api()
      .post(`${url(listOrg)}/${old.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 })
      .expect(200);
  });

  async function walk(query: string): Promise<Company[]> {
    const all: Company[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page += 1) {
      const suffix: string = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
      const res = await api()
        .get(`${url(listOrg)}?limit=2&${query}${suffix}`)
        .set(bearer(owner));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const parsed = companyPageSchema.parse(res.body);
      all.push(...parsed.items);
      cursor = parsed.nextCursor;
      if (cursor === null) return all;
    }
    throw new Error("pagination did not terminate");
  }

  it("excludes archived companies by default and pages every row exactly once per sort", async () => {
    const defaults = await walk("");
    expect(defaults).toHaveLength(7);
    expect(defaults.map((c) => c.name)).not.toContain("Delta");

    for (const sort of ["name", "createdAt", "updatedAt"] as const) {
      const asc = await walk(`sort=${sort}&dir=asc`);
      const desc = await walk(`sort=${sort}&dir=desc`);
      expect(new Set(asc.map((c) => c.id)).size, `${sort} asc has no repeats or gaps`).toBe(7);
      // (sort column, id) is a total order, so descending is exactly the reverse of ascending.
      expect(
        desc.map((c) => c.id),
        `${sort} desc`,
      ).toEqual(asc.map((c) => c.id).reverse());
      if (sort !== "name") {
        for (let i = 1; i < asc.length; i += 1) {
          const previous = asc[i - 1]?.[sort] ?? "";
          const current = asc[i]?.[sort] ?? "";
          expect(previous <= current, `${sort} order`).toBe(true);
        }
      }
    }
  });

  it("filters by archived state, owner, industry and q", async () => {
    const get = async (query: string) => {
      const res = await api()
        .get(`${url(listOrg)}?${query}`)
        .set(bearer(owner));
      expect(res.status).toBe(200);
      return companyPageSchema.parse(res.body).items.map((c) => c.name);
    };
    expect(await get("archived=archived")).toEqual(["Delta"]);
    expect(await get("archived=all&limit=100")).toHaveLength(8);
    expect(await get(`ownerId=${owner.id}&limit=100`)).toHaveLength(7 - 1);
    expect((await get("industry=Software&limit=100")).sort()).toEqual(["Bravo", "alpha"].sort());
    expect(await get("q=%25")).toEqual(["100% Real"]);
    expect(await get("q=_")).toEqual(["A_B Holdings"]);
    expect(await get("q=a_b")).toEqual(["A_B Holdings"]);
    expect(await get("q=CHARL")).toEqual(["Charlie"]);
    expect(await get("q=%20%20")).toHaveLength(7);
  });

  it("rejects limit 101 and a cursor from another ordering with 400", async () => {
    expect(
      (
        await api()
          .get(`${url(listOrg)}?limit=101`)
          .set(bearer(owner))
      ).status,
    ).toBe(400);
    const first = await api()
      .get(`${url(listOrg)}?limit=1&sort=name`)
      .set(bearer(owner));
    const cursor = companyPageSchema.parse(first.body).nextCursor ?? "";
    expect(cursor).not.toBe("");
    for (const query of ["sort=createdAt", "dir=desc"]) {
      const res = await api()
        .get(`${url(listOrg)}?${query}&cursor=${encodeURIComponent(cursor)}`)
        .set(bearer(owner));
      expect(res.status, query).toBe(400);
      expect(problemCode(res)).toBe("VALIDATION_FAILED");
    }
    const tampered = Buffer.from(
      JSON.stringify({ sort: "createdAt", dir: "desc", value: "not a date", id: randomUUID() }),
    ).toString("base64url");
    expect(
      (
        await api()
          .get(`${url(listOrg)}?sort=createdAt&cursor=${tampered}`)
          .set(bearer(owner))
      ).status,
    ).toBe(400);
  });

  it("an outsider gets 404 on every companies route of this organization", async () => {
    const id = seeded[1]?.id ?? randomUUID();
    const calls = [
      () => api().get(url(listOrg)),
      () => api().post(url(listOrg)).send({ name: "x" }),
      () => api().get(`${url(listOrg)}/${id}`),
      () =>
        api()
          .patch(`${url(listOrg)}/${id}`)
          .send({ expectedVersion: 1, name: "x" }),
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
    // ...and nothing was created.
    const { count } = await getAdminClient()
      .from("companies")
      .select("*", { count: "exact", head: true })
      .eq("organization_id", listOrg)
      .eq("name", "x");
    expect(count).toBe(0);
  });

  it("a company id from another organization is a 404 under this organization's route", async () => {
    const foreign = await create(outsider, { name: "Foreign" }, otherOrgId);
    const read = await api()
      .get(`${url(listOrg)}/${foreign.id}`)
      .set(bearer(owner));
    expect(read.status).toBe(404);
    const patch = await api()
      .patch(`${url(listOrg)}/${foreign.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, name: "Stolen" });
    expect(patch.status).toBe(404);
    const row = await getAdminClient()
      .from("companies")
      .select("name, version")
      .eq("id", foreign.id)
      .single();
    expect(row.data).toEqual({ name: "Foreign", version: 1 });
  });
});
