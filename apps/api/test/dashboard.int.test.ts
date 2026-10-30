import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  dashboardSchema,
  organizationSchema,
  pipelinePageSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Dashboard aggregates against local Supabase: every figure is hand-checked below.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let rep: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrgId: string;
let wonId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const url = (id = orgId) => `/api/v1/organizations/${id}/dashboard`;

async function createOrg(user: TestUser, name: string): Promise<string> {
  const res = await api()
    .post("/api/v1/organizations")
    .set(bearer(user))
    .send({ name, slug: `db-${randomUUID().slice(0, 13)}` });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return organizationSchema.parse(res.body).id;
}

async function createDeal(
  user: TestUser,
  body: Record<string, unknown>,
  id = orgId,
): Promise<{ id: string; version: number }> {
  const res = await api().post(`/api/v1/organizations/${id}/deals`).set(bearer(user)).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; version: number };
}

async function moveDeal(user: TestUser, dealId: string, stageId: string, version: number) {
  const res = await api()
    .post(`/api/v1/organizations/${orgId}/deals/${dealId}/move`)
    .set(bearer(user))
    .send({ stageId, expectedVersion: version });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

async function createTask(user: TestUser, body: Record<string, unknown>) {
  const res = await api().post(`/api/v1/organizations/${orgId}/tasks`).set(bearer(user)).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; version: number };
}

function isoShift(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, rep, outsider] = await Promise.all([
    createTestUser({ displayName: "Dashboard Owner" }),
    createTestUser({ displayName: "Dashboard Rep" }),
    createTestUser({ displayName: "Dashboard Outsider" }),
  ]);
  orgId = await createOrg(owner, "Dashboard Int");
  otherOrgId = await createOrg(outsider, "Dashboard Other");
  await adminAddMember(orgId, rep.id, "SALES_REP");

  const pipes = await api().get(`/api/v1/organizations/${orgId}/pipelines`).set(bearer(owner));
  const stages = pipelinePageSchema.parse(pipes.body).items[0]?.stages ?? [];
  wonId = stages.find((stage) => stage.name === "Won")?.id ?? "";

  await createDeal(owner, { name: "Open pipe", value: "1000.50" });
  await createDeal(owner, { name: "Tiny open", value: "0.50" });
  const done = await createDeal(owner, { name: "Won deal", value: "250" });
  await moveDeal(owner, done.id, wonId, done.version);
  // A rep sees the same team dashboard (organization.read, not ownership).
  await createDeal(rep, { name: "Rep open", value: "100" });

  await createTask(owner, { title: "Overdue task", dueAt: isoShift(-86_400_000) });
  await createTask(owner, { title: "Soon task", dueAt: isoShift(2 * 86_400_000) });
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("GET /organizations/:orgId/dashboard", () => {
  it("aggregates money, counts, charts and lists in SQL (no JS summing)", async () => {
    const res = await api().get(url()).set(bearer(owner));
    expect(res.status).toBe(200);
    const dashboard = dashboardSchema.parse(res.body);
    // 1000.50 + 0.50 + 100.00 across three open deals (digits exact, two decimals).
    expect(dashboard.openValue).toBe("1101.00");
    expect(dashboard.wonRevenue).toBe("250.00");
    expect(dashboard.closingThisMonth).toBe(0);
    expect(dashboard.overdueTasks).toBe(1);
    expect(dashboard.dealsByStage.find((group) => group.stageName === "Lead")?.count).toBe(3);
    expect(dashboard.dealsByStage.find((group) => group.stageName === "Won")?.count).toBe(1);
    expect(dashboard.revenueByMonth).toHaveLength(6);
    expect(dashboard.recentDeals).toHaveLength(4);
    expect(dashboard.tasksDueSoon.map((task) => task.title)).toEqual(["Soon task"]);
  });

  it("serves every role and 404s outsiders exactly like an unknown organization", async () => {
    const repRes = await api().get(url()).set(bearer(rep));
    expect(repRes.status).toBe(200);
    expect(dashboardSchema.parse(repRes.body).openValue).toBe("1101.00");
    const unknownId = randomUUID();
    const [unknown, denied] = await Promise.all([
      api().get(url(unknownId)).set(bearer(owner)),
      api().get(url()).set(bearer(outsider)),
    ]);
    expect(unknown.status).toBe(404);
    expect(denied.status).toBe(404);
    const strip = (body: unknown) => ({
      ...problemDetailsSchema.parse(body),
      requestId: undefined,
    });
    expect(strip(denied.body)).toEqual(strip(unknown.body));
  });

  it("never leaks another organization's figures (with a positive control)", async () => {
    const mine = await api().get(url()).set(bearer(owner));
    expect(dashboardSchema.parse(mine.body).openValue).toBe("1101.00");
    const theirs = await api().get(url(otherOrgId)).set(bearer(outsider));
    expect(theirs.status).toBe(200);
    expect(dashboardSchema.parse(theirs.body)).toMatchObject({
      openValue: "0.00",
      wonRevenue: "0.00",
      closingThisMonth: 0,
      overdueTasks: 0,
      recentDeals: [],
      tasksDueSoon: [],
    });
    // An empty org still lists its (empty) default-pipeline stages and six zero months.
    const empty = dashboardSchema.parse(theirs.body);
    expect(empty.dealsByStage).toHaveLength(6);
    expect(empty.dealsByStage.every((group) => group.count === 0)).toBe(true);
    expect(empty.revenueByMonth).toHaveLength(6);
    expect(empty.revenueByMonth.every((bucket) => bucket.revenue === "0.00")).toBe(true);
  });
});
