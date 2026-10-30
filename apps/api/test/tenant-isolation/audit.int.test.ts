import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { cleanupTestUsers } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { auditPageSchema } from "@atlas/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";
import { httpServer } from "../support/test-app.js";
import { createTenants } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Org B must never read org A's audit rows: neither directly (RLS) nor through the endpoint.
// Every "0 rows" has a positive control.
loadEnvFileIfPresent();
const config = loadApiConfig();

let t: Tenants;
let app: NestExpressApplication;

const api = () => request(httpServer(app));
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  t = await createTenants();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();

  // A's company, created through A's own client (trigger writes the audit row atomically).
  const created = await t.a.client.from("companies").insert({
    organization_id: t.orgA.id,
    name: "A secret co",
  });
  expect(created.error).toBeNull();
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("audit tenant isolation", () => {
  it("hides org A's audit rows from org B through direct reads (A reads its own)", async () => {
    const seen = await t.a.client.from("audit_events").select("id", { count: "exact" });
    expect(seen.error).toBeNull();
    expect(seen.data?.length ?? 0).toBeGreaterThan(0);
    // B is an outsider to A: RLS hides every row, and PostgREST reports no error for it.
    const hidden = await t.b.client
      .from("audit_events")
      .select("id", { count: "exact" })
      .eq("organization_id", t.orgA.id);
    expect(hidden.error).toBeNull();
    expect(hidden.data).toEqual([]);
  });

  it("serves only the caller's own org through the API, 404 across the boundary", async () => {
    const mine = await api()
      .get(`/api/v1/organizations/${t.orgA.id}/audit-events?limit=100`)
      .set(bearer(t.a.accessToken));
    expect(mine.status).toBe(200);
    const parsed = auditPageSchema.parse(mine.body);
    expect(parsed.items.length).toBeGreaterThan(0);
    expect(
      parsed.items.every(
        (item) => item.entityType === "company" || item.entityType === "organization",
      ),
    ).toBe(true);

    const foreign = await api()
      .get(`/api/v1/organizations/${t.orgA.id}/audit-events`)
      .set(bearer(t.b.accessToken));
    expect(foreign.status).toBe(404);

    const home = await api()
      .get(`/api/v1/organizations/${t.orgB.id}/audit-events`)
      .set(bearer(t.b.accessToken));
    expect(home.status).toBe(200);
    const homeParsed = auditPageSchema.parse(home.body);
    expect(homeParsed.items.every((item) => item.action === "organization.created")).toBe(true);
  });
});
