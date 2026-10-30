import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { cleanupTestUsers } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { dashboardSchema } from "@atlas/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";
import { httpServer } from "../support/test-app.js";
import { createTenants } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Org B must never see org A's figures through the dashboard: neither through direct reads of
// the underlying tables (RLS, grants) nor through the endpoint. Every "empty" has a positive
// control showing the same shape with data.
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

  // A's secret deal, created through the API (decimal strings over HTTP, D-053).
  const created = await api()
    .post(`/api/v1/organizations/${t.orgA.id}/deals`)
    .set(bearer(t.a.accessToken))
    .send({ name: "A secret deal", value: "777.77", currency: "USD" });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("dashboard tenant isolation", () => {
  it("hides org A's rows from org B through direct reads (A sees its own)", async () => {
    const seen = await t.a.client
      .from("deals")
      .select("id", { count: "exact" })
      .eq("organization_id", t.orgA.id);
    expect(seen.error).toBeNull();
    expect(seen.data?.length).toBe(1);
    const hidden = await t.b.client
      .from("deals")
      .select("id", { count: "exact" })
      .eq("organization_id", t.orgA.id);
    expect(hidden.error).toBeNull();
    expect(hidden.data).toEqual([]);
  });

  it("aggregates only the caller's own org through the API, 404 across the boundary", async () => {
    const mine = await api()
      .get(`/api/v1/organizations/${t.orgA.id}/dashboard`)
      .set(bearer(t.a.accessToken));
    expect(mine.status).toBe(200);
    expect(dashboardSchema.parse(mine.body).openValue).toBe("777.77");

    const foreign = await api()
      .get(`/api/v1/organizations/${t.orgA.id}/dashboard`)
      .set(bearer(t.b.accessToken));
    expect(foreign.status).toBe(404);

    const home = await api()
      .get(`/api/v1/organizations/${t.orgB.id}/dashboard`)
      .set(bearer(t.b.accessToken));
    expect(home.status).toBe(200);
    expect(dashboardSchema.parse(home.body).openValue).toBe("0.00");
  });
});
