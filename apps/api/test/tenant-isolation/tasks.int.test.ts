import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { cleanupTestUsers, getAdminClient } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { problemDetailsSchema, taskPageSchema } from "@atlas/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";
import { httpServer } from "../support/test-app.js";
import { createTenants, expectDomainError, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Org B must not read, write, complete or link into org A's tasks, nor assign org A's users:
// through PostgREST (RLS, grants, composite FKs, the definer RPCs) and through the API. Every
// "0 rows" has a positive control.
loadEnvFileIfPresent();
const config = loadApiConfig();

let t: Tenants;
let app: NestExpressApplication;
let taskA: string;
let companyA: string;
let contactA: string;
let dealA: string;

const FK_VIOLATION = "23503";
const api = () => request(httpServer(app));
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function taskRow(id: string) {
  const { data, error } = await getAdminClient()
    .from("tasks")
    .select("title, status, version, assigned_to")
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data;
}

async function count(orgId: string): Promise<number> {
  const { count: total, error } = await getAdminClient()
    .from("tasks")
    .select("*", { count: "exact", head: true })
    .eq("organization_id", orgId);
  expect(error).toBeNull();
  return total ?? 0;
}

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
  const stage = await admin
    .from("pipeline_stages")
    .select("id")
    .eq("pipeline_id", pipeline.data?.id ?? "")
    .eq("name", "Lead")
    .single();
  const [company, contact, deal] = await Promise.all([
    admin
      .from("companies")
      .insert({ organization_id: t.orgA.id, name: "A co" })
      .select("id")
      .single(),
    admin
      .from("contacts")
      .insert({ organization_id: t.orgA.id, first_name: "A" })
      .select("id")
      .single(),
    admin
      .from("deals")
      .insert({
        organization_id: t.orgA.id,
        owner_id: t.a.id,
        pipeline_id: pipeline.data?.id ?? "",
        pipeline_stage_id: stage.data?.id ?? "",
        name: "A deal",
        currency: "USD",
      })
      .select("id")
      .single(),
  ]);
  [companyA, contactA, dealA] = [
    company.data?.id ?? "",
    contact.data?.id ?? "",
    deal.data?.id ?? "",
  ];
  // A's task, created through A's own client (the production RLS path).
  const task = await t.a.client
    .from("tasks")
    .insert({
      organization_id: t.orgA.id,
      title: "A secret task",
      assigned_to: t.a.id,
      created_by: t.a.id,
      deal_id: dealA,
    })
    .select("id")
    .single();
  expect(task.error).toBeNull();
  taskA = task.data?.id ?? "";
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("tasks: tenant isolation through PostgREST + RLS", () => {
  it("positive control: A's members see A's task", async () => {
    for (const user of [t.a, t.adminA, t.managerA]) {
      const res = await user.client.from("tasks").select("id").eq("organization_id", t.orgA.id);
      expect(res.error).toBeNull();
      expect(res.data?.map((row) => row.id)).toEqual([taskA]);
    }
  });

  it("B selecting A's tasks (by org and id) or listing them gets 0 rows", async () => {
    for (const [column, value] of [
      ["organization_id", t.orgA.id],
      ["id", taskA],
    ] as const) {
      const res = await t.b.client.from("tasks").select("id").eq(column, value);
      expect(res.error).toBeNull();
      expect(res.data).toEqual([]);
    }
    const listed = await t.b.client.rpc("list_tasks", {
      p_org_id: t.orgA.id,
      p_limit: 10,
      p_status: "all",
      p_archived: "all",
    });
    expect(listed.error).toBeNull();
    expect(listed.data).toEqual([]);
    // Positive control: A's own call returns the task.
    const own = await t.a.client.rpc("list_tasks", { p_org_id: t.orgA.id, p_limit: 10 });
    expect(own.data?.map((row) => row.id)).toEqual([taskA]);
  });

  it("B updating A's task changes 0 rows", async () => {
    const res = await t.b.client
      .from("tasks")
      .update({ title: "tampered" })
      .eq("id", taskA)
      .select("id");
    expect(res.error).toBeNull();
    expect(res.data).toEqual([]);
    expect((await taskRow(taskA))?.title).toBe("A secret task");
    // Positive control: A can.
    const own = await t.a.client
      .from("tasks")
      .update({ priority: "HIGH" })
      .eq("id", taskA)
      .select("id");
    expect(own.data).toHaveLength(1);
  });

  it("B cannot delete A's task (no delete grant), and neither can A", async () => {
    expectPgError(await t.b.client.from("tasks").delete().eq("id", taskA), PERMISSION_DENIED);
    expectPgError(await t.a.client.from("tasks").delete().eq("id", taskA), PERMISSION_DENIED);
  });

  it("B inserting into A is refused by RLS, even assigned to themselves", async () => {
    const before = await count(t.orgA.id);
    expectPgError(
      await t.b.client.from("tasks").insert({
        organization_id: t.orgA.id,
        title: "Planted",
        assigned_to: t.b.id,
        created_by: t.b.id,
      }),
      PERMISSION_DENIED,
    );
    expect(await count(t.orgA.id)).toBe(before);
  });

  it("B completing or reopening A's task gets NOT_FOUND from the RPC", async () => {
    const before = await taskRow(taskA);
    for (const rpc of ["complete_task", "reopen_task"] as const) {
      expectDomainError(
        await t.b.client.rpc(rpc, {
          p_org_id: t.orgA.id,
          p_task_id: taskA,
          p_expected_version: before?.version ?? 1,
        }),
        "NOT_FOUND",
      );
      // Through B's own organization id it is not found either.
      expectDomainError(
        await t.b.client.rpc(rpc, {
          p_org_id: t.orgB.id,
          p_task_id: taskA,
          p_expected_version: before?.version ?? 1,
        }),
        "NOT_FOUND",
      );
    }
    expect(await taskRow(taskA)).toEqual(before);
  });

  it("B cannot link a task in B to A's records, nor assign A's users (composite FKs)", async () => {
    const before = await count(t.orgB.id);
    for (const link of [
      { deal_id: dealA },
      { company_id: companyA },
      { contact_id: contactA },
      // B assigning an A member: the assignee must be a member of B.
      { assigned_to: t.a.id },
    ]) {
      expectPgError(
        await t.b.client.from("tasks").insert({
          organization_id: t.orgB.id,
          title: "Cross link",
          created_by: t.b.id,
          assigned_to: t.b.id,
          ...link,
        }),
        FK_VIOLATION,
      );
    }
    expect(await count(t.orgB.id)).toBe(before);
  });
});

describe("tasks: tenant isolation through the API", () => {
  const url = (orgId: string) => `/api/v1/organizations/${orgId}/tasks`;

  it("positive control: A lists and reads their own task", async () => {
    const res = await api().get(url(t.orgA.id)).set(bearer(t.a.accessToken));
    expect(res.status).toBe(200);
    expect(taskPageSchema.parse(res.body).items.map((task) => task.id)).toEqual([taskA]);
    const one = await api()
      .get(`${url(t.orgA.id)}/${taskA}`)
      .set(bearer(t.a.accessToken));
    expect(one.status).toBe(200);
  });

  it("B gets 404 on every route of A's organization and changes nothing", async () => {
    const before = await taskRow(taskA);
    const version = before?.version ?? 1;
    const token = bearer(t.b.accessToken);
    const calls = [
      () => api().get(url(t.orgA.id)).set(token),
      () =>
        api()
          .get(`${url(t.orgA.id)}/${taskA}`)
          .set(token),
      () => api().post(url(t.orgA.id)).set(token).send({ title: "Planted" }),
      () =>
        api()
          .patch(`${url(t.orgA.id)}/${taskA}`)
          .set(token)
          .send({ expectedVersion: version, title: "x" }),
      ...["complete", "reopen", "archive", "unarchive"].map(
        (action) => () =>
          api()
            .post(`${url(t.orgA.id)}/${taskA}/${action}`)
            .set(token)
            .send({ expectedVersion: version }),
      ),
    ];
    for (const call of calls) expect((await call()).status).toBe(404);
    expect(await taskRow(taskA)).toEqual(before);
  });

  it("B addressing A's task through B's own organization gets 404", async () => {
    const token = bearer(t.b.accessToken);
    expect(
      (
        await api()
          .get(`${url(t.orgB.id)}/${taskA}`)
          .set(token)
      ).status,
    ).toBe(404);
    const patch = await api()
      .patch(`${url(t.orgB.id)}/${taskA}`)
      .set(token)
      .send({ expectedVersion: 1, title: "x" });
    expect(patch.status).toBe(404);
    const complete = await api()
      .post(`${url(t.orgB.id)}/${taskA}/complete`)
      .set(token)
      .send({ expectedVersion: 1 });
    expect(complete.status).toBe(404);
  });

  it.each([
    ["dealId", "DEAL_NOT_FOUND"],
    ["companyId", "COMPANY_NOT_FOUND"],
    ["contactId", "CONTACT_NOT_FOUND"],
    ["assignedTo", "ASSIGNEE_NOT_MEMBER"],
  ])("B using A's %s answers 422 %s, same as a nonexistent id", async (key, code) => {
    const target = { dealId: dealA, companyId: companyA, contactId: contactA, assignedTo: t.a.id }[
      key
    ];
    const before = await count(t.orgB.id);
    const post = (id: string) =>
      api()
        .post(url(t.orgB.id))
        .set(bearer(t.b.accessToken))
        .send({ title: "Cross link", [key]: id });
    const foreign = await post(target ?? "");
    const missing = await post(randomUUID());
    expect(foreign.status).toBe(422);
    expect(problemDetailsSchema.parse(foreign.body).code).toBe(code);
    expect(missing.status).toBe(422);
    // Identical bodies apart from the request id: nothing reveals that A's record exists.
    const withoutRequestId = (body: unknown) => ({
      ...problemDetailsSchema.parse(body),
      requestId: undefined,
    });
    expect(withoutRequestId(missing.body)).toEqual(withoutRequestId(foreign.body));
    expect(await count(t.orgB.id)).toBe(before);
  });
});
