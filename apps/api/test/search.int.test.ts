import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  companySchema,
  globalSearchResponseSchema,
  organizationSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { GlobalSearchResponse } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Global search against local Supabase: real Auth, JWKS, RLS, column grants and trigram-backed
// `ilike` selects. Every cross-tenant assertion has a positive control.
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
const url = (id = orgId) => `/api/v1/organizations/${id}/search`;

async function createOrg(user: TestUser, name: string): Promise<string> {
  const res = await api()
    .post("/api/v1/organizations")
    .set(bearer(user))
    .send({ name, slug: `gs-${randomUUID().slice(0, 13)}` });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return organizationSchema.parse(res.body).id;
}

async function search(
  user: TestUser,
  params: Record<string, string>,
  id = orgId,
): Promise<{ status: number; body: GlobalSearchResponse }> {
  const res = await api().get(url(id)).set(bearer(user)).query(params);
  return { status: res.status, body: res.body as GlobalSearchResponse };
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, rep, outsider] = await Promise.all([
    createTestUser({ displayName: "Search Owner" }),
    createTestUser({ displayName: "Search Rep" }),
    createTestUser({ displayName: "Search Outsider" }),
  ]);
  orgId = await createOrg(owner, "Search Int");
  otherOrgId = await createOrg(outsider, "Search Other");
  await adminAddMember(orgId, rep.id, "SALES_REP");

  const post = (path: string, body: Record<string, unknown>, user = owner, id = orgId) =>
    api().post(`/api/v1/organizations/${id}/${path}`).set(bearer(user)).send(body);
  // One match per table on "Acme", plus distractors that must not match.
  for (const [path, body] of [
    ["companies", { name: "Acme Corporation", domain: "acme.example" }],
    ["companies", { name: "Unrelated Co" }],
    ["contacts", { firstName: "Alice", lastName: "Acme", email: "alice@acme.example" }],
    ["contacts", { firstName: "Bob", lastName: "Nope" }],
    ["deals", { name: "Acme Enterprise Renewal", value: "1000", currency: "USD" }],
    ["deals", { name: "Small Fry", value: "10", currency: "USD" }],
  ] as const) {
    const res = await post(path, body);
    expect(res.status, `${path} ${JSON.stringify(body)}: ${JSON.stringify(res.body)}`).toBe(201);
  }
  // An archived Acme company must not surface.
  const archived = await post("companies", { name: "Acme Archived" });
  expect(archived.status).toBe(201);
  const archivedId = companySchema.parse(archived.body).id;
  const archive = await api()
    .post(`/api/v1/organizations/${orgId}/companies/${archivedId}/archive`)
    .set(bearer(owner))
    .send({ expectedVersion: 1 });
  expect(archive.status).toBe(200);
  // A literal-% company for the metacharacter test.
  const pct = await post("companies", { name: "100% Real" });
  expect(pct.status).toBe(201);
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("GET /organizations/:orgId/search", () => {
  it("groups hits by type and excludes archived records", async () => {
    const { status, body } = await search(owner, { q: "acme" });
    expect(status).toBe(200);
    const parsed = globalSearchResponseSchema.parse(body);
    expect(parsed.companies.map((c) => c.name)).toEqual(["Acme Corporation"]);
    expect(parsed.contacts.map((c) => c.fullName)).toEqual(["Alice Acme"]);
    expect(parsed.deals.map((d) => d.name)).toEqual(["Acme Enterprise Renewal"]);
  });

  it("matches contacts by email as well as by name", async () => {
    const { status, body } = await search(rep, { q: "alice@acme" });
    expect(status).toBe(200);
    expect(globalSearchResponseSchema.parse(body).contacts.map((c) => c.fullName)).toEqual([
      "Alice Acme",
    ]);
  });

  it("caps every group at the per-group limit", async () => {
    const { status, body } = await search(owner, { q: "e", limit: "1" });
    expect(status).toBe(200);
    const parsed = globalSearchResponseSchema.parse(body);
    for (const group of [parsed.companies, parsed.contacts, parsed.deals]) {
      expect(group.length).toBeLessThanOrEqual(1);
    }
  });

  it("treats LIKE metacharacters as literals", async () => {
    const { status, body } = await search(owner, { q: "100%" });
    expect(status).toBe(200);
    expect(globalSearchResponseSchema.parse(body).companies.map((c) => c.name)).toEqual([
      "100% Real",
    ]);
  });

  it("answers 400 for a blank query or an out-of-range limit", async () => {
    for (const params of [{ q: "  " }, { q: "ac", limit: "0" }, { q: "ac", limit: "11" }]) {
      const res = await api().get(url()).set(bearer(owner)).query(params);
      expect(res.status, JSON.stringify(params)).toBe(400);
      expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    }
  });

  it("answers 404 for an unknown organization and for an outsider, with identical bodies", async () => {
    const unknownId = randomUUID();
    const [unknown, denied] = await Promise.all([
      api().get(url(unknownId)).set(bearer(owner)).query({ q: "acme" }),
      api().get(url()).set(bearer(outsider)).query({ q: "acme" }),
    ]);
    expect(unknown.status).toBe(404);
    expect(denied.status).toBe(404);
    // requestId differs per request; everything else must match exactly.
    const strip = (body: unknown) => ({
      ...problemDetailsSchema.parse(body),
      requestId: undefined,
    });
    expect(strip(denied.body)).toEqual(strip(unknown.body));
  });

  it("never returns another organization's rows (with a positive control)", async () => {
    // Positive control: the owner sees the Acme company in their own org.
    const mine = await search(owner, { q: "acme" });
    expect(mine.status).toBe(200);
    expect(globalSearchResponseSchema.parse(mine.body).companies).toHaveLength(1);
    // The outsider's own org has no Acme rows, and org A's rows never leak into it.
    const theirs = await search(outsider, { q: "acme" }, otherOrgId);
    expect(theirs.status).toBe(200);
    expect(globalSearchResponseSchema.parse(theirs.body)).toEqual({
      companies: [],
      contacts: [],
      deals: [],
    });
  });
});
