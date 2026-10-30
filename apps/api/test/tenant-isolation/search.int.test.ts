import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { cleanupTestUsers, getAdminClient } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { globalSearchResponseSchema } from "@atlas/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";
import { httpServer } from "../support/test-app.js";
import { createTenants } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Org B must never see org A's companies, contacts or deals through global search: neither
// through direct table reads (RLS, grants) nor through the API endpoint. Every "0 rows" has a
// positive control.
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

  const admin = getAdminClient();
  const pipeline = await admin
    .from("pipelines")
    .select("id")
    .eq("organization_id", t.orgA.id)
    .eq("is_default", true)
    .single();
  expect(pipeline.error).toBeNull();
  const stage = await admin
    .from("pipeline_stages")
    .select("id")
    .eq("pipeline_id", pipeline.data?.id ?? "")
    .eq("name", "Lead")
    .single();
  expect(stage.error).toBeNull();
  for (const seed of [
    admin.from("companies").insert({ organization_id: t.orgA.id, name: "Apex Widgets" }),
    admin
      .from("contacts")
      .insert({ organization_id: t.orgA.id, first_name: "Apex", last_name: "Person" }),
    admin.from("deals").insert({
      organization_id: t.orgA.id,
      owner_id: t.a.id,
      pipeline_id: pipeline.data?.id ?? "",
      pipeline_stage_id: stage.data?.id ?? "",
      name: "Apex Renewal",
      currency: "USD",
    }),
  ]) {
    const { error } = await seed.select("id").single();
    expect(error).toBeNull();
  }
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("global search tenant isolation", () => {
  it("hides org A's rows from org B through direct reads (A sees its own)", async () => {
    const seen = await t.a.client
      .from("companies")
      .select("id", { count: "exact" })
      .eq("organization_id", t.orgA.id)
      .ilike("name", "%apex%");
    expect(seen.error).toBeNull();
    expect(seen.data?.length).toBe(1);
    const hidden = await t.b.client
      .from("companies")
      .select("id", { count: "exact" })
      .eq("organization_id", t.orgA.id)
      .ilike("name", "%apex%");
    expect(hidden.error).toBeNull();
    expect(hidden.data).toEqual([]);
  });

  it("returns only the caller's own org through the API, 404 across the boundary", async () => {
    const mine = await api()
      .get(`/api/v1/organizations/${t.orgA.id}/search`)
      .set(bearer(t.a.accessToken))
      .query({ q: "apex" });
    expect(mine.status).toBe(200);
    const parsed = globalSearchResponseSchema.parse(mine.body);
    expect(parsed.companies.map((c) => c.name)).toEqual(["Apex Widgets"]);
    expect(parsed.contacts.map((c) => c.fullName)).toEqual(["Apex Person"]);
    expect(parsed.deals.map((d) => d.name)).toEqual(["Apex Renewal"]);

    const foreign = await api()
      .get(`/api/v1/organizations/${t.orgA.id}/search`)
      .set(bearer(t.b.accessToken))
      .query({ q: "apex" });
    expect(foreign.status).toBe(404);

    const home = await api()
      .get(`/api/v1/organizations/${t.orgB.id}/search`)
      .set(bearer(t.b.accessToken))
      .query({ q: "apex" });
    expect(home.status).toBe(200);
    expect(globalSearchResponseSchema.parse(home.body)).toEqual({
      companies: [],
      contacts: [],
      deals: [],
    });
  });
});
