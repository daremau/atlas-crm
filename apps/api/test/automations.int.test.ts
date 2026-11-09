import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { automationRulePageSchema, automationRuleSchema } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let admin: TestUser;
let manager: TestUser;
let rep: TestUser;
let outsider: TestUser;
let orgId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const base = () => `/api/v1/organizations/${orgId}/automations`;
const STAGE = "11111111-1111-4111-8111-111111111111";

function ruleBody(name = "Manager review") {
  return {
    name,
    conditions: [
      { field: "stage", operator: "equals", value: STAGE },
      { field: "value", operator: "gt", value: "20000" },
    ],
    actions: [{ type: "create_task", title: "Review the deal" }],
  };
}

async function createRule(user: TestUser = owner, name?: string) {
  const res = await api().post(base()).set(bearer(user)).send(ruleBody(name));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return automationRuleSchema.parse(res.body);
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, admin, manager, rep, outsider] = await Promise.all([
    createTestUser({ displayName: "Automation Owner" }),
    createTestUser({ displayName: "Automation Admin" }),
    createTestUser({ displayName: "Automation Manager" }),
    createTestUser({ displayName: "Automation Rep" }),
    createTestUser({ displayName: "Automation Outsider" }),
  ]);
  const created = await api()
    .post("/api/v1/organizations")
    .set(bearer(owner))
    .send({ name: "Automation Org", slug: `au-${randomUUID().slice(0, 12)}` });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  orgId = (created.body as { id: string }).id;
  await adminAddMember(orgId, admin.id, "ADMIN");
  await adminAddMember(orgId, manager.id, "MANAGER");
  await adminAddMember(orgId, rep.id, "SALES_REP");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("automation rules API", () => {
  it("creates a rule with defaults and lists/reads it", async () => {
    const created = await createRule(owner, "First rule");
    expect(created).toMatchObject({
      organizationId: orgId,
      name: "First rule",
      enabled: true,
      triggerType: "deal.stage_changed",
      createdBy: owner.id,
      version: 1,
    });
    expect(created.conditions[1]).toMatchObject({
      field: "value",
      operator: "gt",
      value: "20000.00",
    });
    expect(created.actions[0]).toMatchObject({
      type: "create_task",
      title: "Review the deal",
      assignee: "rule_creator",
      priority: "MEDIUM",
      dueInDays: 3,
    });

    const list = await api().get(base()).set(bearer(owner));
    expect(list.status).toBe(200);
    expect(automationRulePageSchema.parse(list.body).items.map((rule) => rule.id)).toContain(
      created.id,
    );
    const one = await api().get(`${base()}/${created.id}`).set(bearer(owner));
    expect(one.status).toBe(200);
    expect(automationRuleSchema.parse(one.body).name).toBe("First rule");
  });

  it("updates with a version check and rejects stale saves with 409", async () => {
    const rule = await createRule(owner, "Updatable");
    const updated = await api()
      .patch(`${base()}/${rule.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: rule.version, name: "Renamed", enabled: false });
    expect(updated.status).toBe(200);
    const after = automationRuleSchema.parse(updated.body);
    expect(after).toMatchObject({ name: "Renamed", enabled: false, version: 2 });

    const stale = await api()
      .patch(`${base()}/${rule.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: rule.version, name: "Hijacked" });
    expect(stale.status).toBe(409);
    expect((stale.body as { code: string }).code).toBe("VERSION_CONFLICT");
    const reread = await api().get(`${base()}/${rule.id}`).set(bearer(owner));
    expect(automationRuleSchema.parse(reread.body)).toMatchObject({ name: "Renamed", version: 2 });
  });

  it("rejects invalid condition and action payloads with 400", async () => {
    for (const body of [
      { ...ruleBody(), conditions: [] },
      { ...ruleBody(), conditions: [{ field: "value", operator: "gt", value: "1.234" }] },
      { ...ruleBody(), actions: [{ type: "send_email", title: "x" }] },
      { ...ruleBody(), actions: [{ type: "create_task", title: "x", priority: "URGENT" }] },
    ]) {
      const res = await api().post(base()).set(bearer(owner)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((res.body as { code: string }).code).toBe("VALIDATION_FAILED");
    }
  });

  it("enable/disable is version-checked and idempotent in the requested state", async () => {
    const rule = await createRule(owner, "Toggle");
    const disabled = await api()
      .post(`${base()}/${rule.id}/disable`)
      .set(bearer(owner))
      .send({ expectedVersion: rule.version });
    expect(disabled.status).toBe(200);
    const off = automationRuleSchema.parse(disabled.body);
    expect(off).toMatchObject({ enabled: false, version: 2 });

    // Already disabled, even with a stale version: no-op, no bump.
    const again = await api()
      .post(`${base()}/${rule.id}/disable`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 });
    expect(again.status).toBe(200);
    expect(automationRuleSchema.parse(again.body)).toMatchObject({ enabled: false, version: 2 });

    const enabled = await api()
      .post(`${base()}/${rule.id}/enable`)
      .set(bearer(owner))
      .send({ expectedVersion: off.version });
    expect(enabled.status).toBe(200);
    expect(automationRuleSchema.parse(enabled.body)).toMatchObject({ enabled: true, version: 3 });
  });

  it("answers 404 for unknown rules", async () => {
    const unknown = randomUUID();
    const calls = [
      await api().get(`${base()}/${unknown}`).set(bearer(owner)),
      await api()
        .patch(`${base()}/${unknown}`)
        .set(bearer(owner))
        .send({ expectedVersion: 1, enabled: false }),
      await api()
        .post(`${base()}/${unknown}/enable`)
        .set(bearer(owner))
        .send({ expectedVersion: 1 }),
      await api()
        .post(`${base()}/${unknown}/disable`)
        .set(bearer(owner))
        .send({ expectedVersion: 1 }),
      await api().delete(`${base()}/${unknown}`).set(bearer(owner)),
    ];
    for (const res of calls) {
      expect(res.status).toBe(404);
    }
  });

  it("denies managers and reps, and hides another tenant's rules (404)", async () => {
    const rule = await createRule(owner, "Private");
    for (const user of [manager, rep]) {
      const list = await api().get(base()).set(bearer(user));
      expect(list.status).toBe(403);
      const create = await api().post(base()).set(bearer(user)).send(ruleBody("No"));
      expect(create.status).toBe(403);
      const one = await api().get(`${base()}/${rule.id}`).set(bearer(user));
      expect(one.status).toBe(403);
    }
    const outsiderGet = await api().get(`${base()}/${rule.id}`).set(bearer(outsider));
    expect(outsiderGet.status).toBe(404);
    const outsiderList = await api().get(base()).set(bearer(outsider));
    expect(outsiderList.status).toBe(404);
  });

  it("an admin may manage rules", async () => {
    const rule = await createRule(admin, "Admin rule");
    expect(rule.createdBy).toBe(admin.id);
  });

  it("deletes a rule; it is gone afterwards", async () => {
    const rule = await createRule(owner, "Disposable");
    const removed = await api().delete(`${base()}/${rule.id}`).set(bearer(owner));
    expect(removed.status).toBe(204);
    const gone = await api().get(`${base()}/${rule.id}`).set(bearer(owner));
    expect(gone.status).toBe(404);
  });

  it("paginates newest first", async () => {
    for (let index = 0; index < 3; index += 1) {
      await createRule(owner, `Page rule ${String(index)}`);
    }
    const first = await api().get(base()).query({ limit: 2 }).set(bearer(owner));
    const page = automationRulePageSchema.parse(first.body);
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).not.toBeNull();
    const second = await api()
      .get(base())
      .query({ limit: 2, cursor: page.nextCursor ?? "" })
      .set(bearer(owner));
    expect(second.status).toBe(200);
    const next = automationRulePageSchema.parse(second.body);
    expect(next.items.length).toBeGreaterThan(0);
    expect(next.items[0]?.id).not.toBe(page.items[0]?.id);
  });
});
