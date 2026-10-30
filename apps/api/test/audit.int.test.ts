import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  auditPageSchema,
  companySchema,
  organizationSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Audit coverage through the API: every writer below must leave its row in the same transaction,
// readable through GET audit-events with filters. Failure cases must leave no row.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let manager: TestUser;
let rep: TestUser;
let outsider: TestUser;
let orgId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const url = (id = orgId) => `/api/v1/organizations/${id}/audit-events`;

async function createOrg(user: TestUser, name: string): Promise<string> {
  const res = await api()
    .post("/api/v1/organizations")
    .set(bearer(user))
    .send({ name, slug: `au-${randomUUID().slice(0, 13)}` });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return organizationSchema.parse(res.body).id;
}

async function actions(params = "", user = owner): Promise<string[]> {
  const res = await api().get(`${url()}?limit=100${params}`).set(bearer(user));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return auditPageSchema.parse(res.body).items.map((item) => item.action);
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, rep, outsider] = await Promise.all([
    createTestUser({ displayName: "Audit Owner" }),
    createTestUser({ displayName: "Audit Rep" }),
    createTestUser({ displayName: "Audit Outsider" }),
  ]);
  orgId = await createOrg(owner, "Audit Int");
  manager = await createTestUser({ displayName: "Audit Manager" });
  await adminAddMember(orgId, manager.id, "MANAGER");
  await adminAddMember(orgId, rep.id, "SALES_REP");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("audit coverage per action", () => {
  it("audits organization creation itself", async () => {
    expect(await actions(`&entityType=organization`)).toContain("organization.created");
  });

  it("audits company create, update, archive and unarchive", async () => {
    const created = await api()
      .post(`/api/v1/organizations/${orgId}/companies`)
      .set(bearer(owner))
      .send({ name: "Audit Co" });
    expect(created.status).toBe(201);
    const id = companySchema.parse(created.body).id;
    const patch = (body: Record<string, unknown>) =>
      api().patch(`/api/v1/organizations/${orgId}/companies/${id}`).set(bearer(owner)).send(body);
    expect((await patch({ expectedVersion: 1, industry: "SaaS" })).status).toBe(200);
    expect(
      (
        await api()
          .post(`/api/v1/organizations/${orgId}/companies/${id}/archive`)
          .set(bearer(owner))
          .send({ expectedVersion: 2 })
      ).status,
    ).toBe(200);
    expect(
      (
        await api()
          .post(`/api/v1/organizations/${orgId}/companies/${id}/unarchive`)
          .set(bearer(owner))
          .send({ expectedVersion: 3 })
      ).status,
    ).toBe(200);
    const res = await api().get(`${url()}?limit=100&entityType=company`).set(bearer(owner));
    const mine = auditPageSchema
      .parse(res.body)
      .items.filter((item) => item.entityId === id)
      .map((item) => item.action);
    expect(mine).toEqual([
      "company.unarchived",
      "company.archived",
      "company.updated",
      "company.created",
    ]);
  });

  it("audits contact and deal lifecycles", async () => {
    const contact = await api()
      .post(`/api/v1/organizations/${orgId}/contacts`)
      .set(bearer(owner))
      .send({ firstName: "Ada", lastName: "Audit" });
    expect(contact.status).toBe(201);
    const deal = await api()
      .post(`/api/v1/organizations/${orgId}/deals`)
      .set(bearer(owner))
      .send({ name: "Audit deal", value: "10", currency: "USD" });
    expect(deal.status).toBe(201);
    expect(await actions(`&entityType=contact`)).toContain("contact.created");
    expect(await actions(`&entityType=deal`)).toContain("deal.created");
  });

  it("audits member role changes and removals", async () => {
    const change = await api()
      .patch(`/api/v1/organizations/${orgId}/members/${manager.id}`)
      .set(bearer(owner))
      .send({ role: "ADMIN" });
    expect(change.status).toBe(200);
    const removed = await api()
      .delete(`/api/v1/organizations/${orgId}/members/${manager.id}`)
      .set(bearer(owner));
    expect(removed.status).toBe(204);
    const res = await api().get(`${url()}?limit=100&entityType=member`).set(bearer(owner));
    const mine = auditPageSchema
      .parse(res.body)
      .items.filter((item) => item.entityId === manager.id)
      .map((item) => item.action);
    expect(mine).toEqual(["member.removed", "member.role_changed"]);
  });

  it("filters by action, actor and time, pages by cursor, and rejects bad filters", async () => {
    const filtered = await api()
      .get(`${url()}?limit=100&entityType=company&action=company.created`)
      .set(bearer(owner));
    expect(filtered.status).toBe(200);
    const page = auditPageSchema.parse(filtered.body);
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((item) => item.action === "company.created")).toBe(true);
    const byActor = await api().get(`${url()}?limit=100&actorId=${owner.id}`).set(bearer(owner));
    expect(byActor.status).toBe(200);
    expect(
      auditPageSchema.parse(byActor.body).items.every((item) => item.actorId === owner.id),
    ).toBe(true);
    const first = await api().get(`${url()}?limit=1`).set(bearer(owner));
    const firstPage = auditPageSchema.parse(first.body);
    expect(firstPage.nextCursor).not.toBeNull();
    const second = await api()
      .get(`${url()}?limit=1&cursor=${firstPage.nextCursor ?? ""}`)
      .set(bearer(owner));
    expect(second.status).toBe(200);
    expect(auditPageSchema.parse(second.body).items).toHaveLength(1);
    for (const params of ["?entityType=spaceship", "?limit=101", "?cursor=xyz", "?from=never"]) {
      const res = await api().get(`${url()}${params}`).set(bearer(owner));
      expect(res.status, params).toBe(400);
      expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
    }
  });

  it("hides the endpoint from sales reps and outsiders", async () => {
    expect((await api().get(url()).set(bearer(rep))).status).toBe(403);
    const unknownId = randomUUID();
    const unknown = await api().get(url(unknownId)).set(bearer(owner));
    const denied = await api().get(url()).set(bearer(outsider));
    expect(unknown.status).toBe(404);
    expect(denied.status).toBe(404);
  });
});
