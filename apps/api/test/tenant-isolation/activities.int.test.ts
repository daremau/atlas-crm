import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { cleanupTestUsers, getAdminClient } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { problemDetailsSchema } from "@atlas/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";
import { httpServer } from "../support/test-app.js";
import { createTenants, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Org B must not read, write or link into org A's activities: through PostgREST (RLS, grants,
// composite FKs) and through the API. Every "0 rows" has a positive control.
loadEnvFileIfPresent();
const config = loadApiConfig();

let t: Tenants;
let app: NestExpressApplication;
let dealA: string;
let companyA: string;
let contactA: string;
let dealB: string;
let companyB: string;
let contactB: string;
let activityA: string;

const FK_VIOLATION = "23503";
const api = () => request(httpServer(app));
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function count(orgId: string): Promise<number> {
  const { count: total, error } = await getAdminClient()
    .from("activities")
    .select("*", { count: "exact", head: true })
    .eq("organization_id", orgId);
  expect(error).toBeNull();
  return total ?? 0;
}

/** Seeds one company, contact and deal as the table owner (the fixtures are not under test). */
async function seed(ownerId: string, orgId: string, label: string) {
  const admin = getAdminClient();
  const pipeline = await admin
    .from("pipelines")
    .select("id")
    .eq("organization_id", orgId)
    .eq("is_default", true)
    .single();
  const stage = await admin
    .from("pipeline_stages")
    .select("id")
    .eq("pipeline_id", pipeline.data?.id ?? "")
    .eq("name", "Lead")
    .single();
  const [company, contact, deal] = await Promise.all([
    admin
      .from("companies")
      .insert({ organization_id: orgId, name: `${label} co` })
      .select("id")
      .single(),
    admin
      .from("contacts")
      .insert({ organization_id: orgId, first_name: label })
      .select("id")
      .single(),
    admin
      .from("deals")
      .insert({
        organization_id: orgId,
        owner_id: ownerId,
        pipeline_id: pipeline.data?.id ?? "",
        pipeline_stage_id: stage.data?.id ?? "",
        name: `${label} deal`,
        currency: "USD",
      })
      .select("id")
      .single(),
  ]);
  expect(company.error).toBeNull();
  expect(contact.error).toBeNull();
  expect(deal.error).toBeNull();
  return {
    company: company.data?.id ?? "",
    contact: contact.data?.id ?? "",
    deal: deal.data?.id ?? "",
  };
}

beforeAll(async () => {
  t = await createTenants();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  const a = await seed(t.a.id, t.orgA.id, "A-act");
  const b = await seed(t.b.id, t.orgB.id, "B-act");
  [dealA, companyA, contactA] = [a.deal, a.company, a.contact];
  [dealB, companyB, contactB] = [b.deal, b.company, b.contact];
  const note = await t.a.client
    .from("activities")
    .insert({
      organization_id: t.orgA.id,
      deal_id: dealA,
      actor_id: t.a.id,
      type: "NOTE",
      body: "A secret",
    })
    .select("id")
    .single();
  expect(note.error).toBeNull();
  activityA = note.data?.id ?? "";
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("activities: tenant isolation through PostgREST + RLS", () => {
  it("positive control: A's members see A's activity", async () => {
    for (const user of [t.a, t.adminA, t.managerA]) {
      const res = await user.client.from("activities").select("id").eq("deal_id", dealA);
      expect(res.error).toBeNull();
      expect(res.data?.map((row) => row.id)).toEqual([activityA]);
    }
  });

  it("B selecting A's activities (by org, deal and id) gets 0 rows", async () => {
    for (const column of ["organization_id", "deal_id", "id"] as const) {
      const value = { organization_id: t.orgA.id, deal_id: dealA, id: activityA }[column];
      const res = await t.b.client.from("activities").select("id").eq(column, value);
      expect(res.error).toBeNull();
      expect(res.data).toEqual([]);
    }
  });

  it("B inserting into A is refused by RLS, even as themselves", async () => {
    const before = await count(t.orgA.id);
    expectPgError(
      await t.b.client.from("activities").insert({
        organization_id: t.orgA.id,
        deal_id: dealA,
        actor_id: t.b.id,
        type: "NOTE",
        body: "Planted",
      }),
      PERMISSION_DENIED,
    );
    expect(await count(t.orgA.id)).toBe(before);
  });

  it("B cannot update or delete A's activity", async () => {
    expectPgError(
      await t.b.client.from("activities").update({ body: "tampered" }).eq("id", activityA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.b.client.from("activities").delete().eq("id", activityA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client.from("activities").update({ body: "tampered" }).eq("id", activityA),
      PERMISSION_DENIED,
    );
    const row = await getAdminClient()
      .from("activities")
      .select("body")
      .eq("id", activityA)
      .single();
    expect(row.data?.body).toBe("A secret");
  });

  it("B cannot link an activity in B to A's deal, company or contact (composite FK)", async () => {
    const before = await count(t.orgB.id);
    for (const link of [{ deal_id: dealA }, { company_id: companyA }, { contact_id: contactA }]) {
      expectPgError(
        await t.b.client.from("activities").insert({
          organization_id: t.orgB.id,
          actor_id: t.b.id,
          type: "NOTE",
          body: "Cross link",
          ...link,
        }),
        FK_VIOLATION,
      );
    }
    expect(await count(t.orgB.id)).toBe(before);
  });
});

describe("activities: tenant isolation through the API", () => {
  const listUrl = (orgId: string, query: string) =>
    `/api/v1/organizations/${orgId}/activities?${query}`;

  it("positive control: A lists their own activity", async () => {
    const res = await api()
      .get(listUrl(t.orgA.id, `dealId=${dealA}`))
      .set(bearer(t.a.accessToken));
    expect(res.status).toBe(200);
    expect((res.body as { items: unknown[] }).items).toHaveLength(1);
  });

  it("B listing A's org gets 404 (membership), never A's data", async () => {
    const res = await api()
      .get(listUrl(t.orgA.id, `dealId=${dealA}`))
      .set(bearer(t.b.accessToken));
    expect(res.status).toBe(404);
  });

  it("B posting into A's org gets 404", async () => {
    const before = await count(t.orgA.id);
    const res = await api()
      .post(`/api/v1/organizations/${t.orgA.id}/activities`)
      .set(bearer(t.b.accessToken))
      .send({ type: "NOTE", body: "Planted", dealId: dealA });
    expect(res.status).toBe(404);
    expect(await count(t.orgA.id)).toBe(before);
  });

  it("B listing their own org with A's deal id gets an empty page", async () => {
    const res = await api()
      .get(listUrl(t.orgB.id, `dealId=${dealA}`))
      .set(bearer(t.b.accessToken));
    expect(res.status).toBe(200);
    expect((res.body as { items: unknown[] }).items).toEqual([]);
  });

  it.each([
    ["dealId", "DEAL_NOT_FOUND"],
    ["companyId", "COMPANY_NOT_FOUND"],
    ["contactId", "CONTACT_NOT_FOUND"],
  ])("B linking A's %s answers 422 %s, same as a nonexistent id", async (key, code) => {
    const target = { dealId: dealA, companyId: companyA, contactId: contactA }[key];
    const before = await count(t.orgB.id);
    const post = (id: string) =>
      api()
        .post(`/api/v1/organizations/${t.orgB.id}/activities`)
        .set(bearer(t.b.accessToken))
        .send({ type: "NOTE", body: "Cross link", [key]: id });
    const foreign = await post(target ?? "");
    const missing = await post(randomUUID());
    expect(foreign.status).toBe(422);
    expect(problemDetailsSchema.parse(foreign.body).code).toBe(code);
    expect(missing.status).toBe(422);
    expect(problemDetailsSchema.parse(missing.body).detail).toBe(
      problemDetailsSchema.parse(foreign.body).detail,
    );
    expect(await count(t.orgB.id)).toBe(before);
    // B's own records still work (positive control).
    const own = await post({ dealId: dealB, companyId: companyB, contactId: contactB }[key] ?? "");
    expect(own.status).toBe(201);
  });
});
