import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  activityPageSchema,
  activitySchema,
  companySchema,
  contactSchema,
  dealSchema,
  organizationSchema,
  pipelineSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Activity } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// CRM-026 against local Supabase: real Auth, RLS, column grants, composite FKs and the SYSTEM
// activity written by move_deal_to_stage.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let rep: TestUser;
let orgId: string;
let companyId: string;
let contactId: string;
let dealId: string;
let wonId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const orgUrl = () => `/api/v1/organizations/${orgId}`;
const url = () => `${orgUrl()}/activities`;

function problemCode(res: request.Response): string {
  return problemDetailsSchema.parse(res.body).code;
}

function post(user: TestUser, body: Record<string, unknown>) {
  return api().post(url()).set(bearer(user)).send(body);
}

async function log(user: TestUser, body: Record<string, unknown>): Promise<Activity> {
  const res = await post(user, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return activitySchema.parse(res.body);
}

async function list(user: TestUser, query: string) {
  const res = await api().get(`${url()}?${query}`).set(bearer(user));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return activityPageSchema.parse(res.body);
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, rep] = await Promise.all([
    createTestUser({ displayName: "Activities Owner" }),
    createTestUser({ displayName: "Activities Rep" }),
  ]);
  const created = await api()
    .post("/api/v1/organizations")
    .set(bearer(owner))
    .send({ name: "Activities Int", slug: `ac-${randomUUID().slice(0, 13)}` });
  expect(created.status).toBe(201);
  orgId = organizationSchema.parse(created.body).id;
  await adminAddMember(orgId, rep.id, "SALES_REP");
  const company = await api()
    .post(`${orgUrl()}/companies`)
    .set(bearer(owner))
    .send({ name: "Activities Co" });
  companyId = companySchema.parse(company.body).id;
  const contact = await api()
    .post(`${orgUrl()}/contacts`)
    .set(bearer(owner))
    .send({ firstName: "Activity" });
  contactId = contactSchema.parse(contact.body).id;
  const deal = await api()
    .post(`${orgUrl()}/deals`)
    .set(bearer(owner))
    .send({ name: "Activities deal", value: "10.00" });
  dealId = dealSchema.parse(deal.body).id;
  const pipelines = await api().get(`${orgUrl()}/pipelines`).set(bearer(owner));
  const pipeline = pipelineSchema.parse((pipelines.body as { items: unknown[] }).items[0]);
  wonId = pipeline.stages.find((stage) => stage.name === "Won")?.id ?? "";
  expect(wonId).not.toBe("");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("POST /activities", () => {
  it("logs each user type on a deal, a company and a contact", async () => {
    const targets: { dealId?: string; companyId?: string; contactId?: string }[] = [
      { dealId },
      { companyId },
      { contactId },
      { companyId, contactId, dealId },
    ];
    for (const type of ["NOTE", "CALL", "MEETING", "EMAIL"] as const) {
      for (const target of targets) {
        const activity = await log(rep, { type, body: `  ${type} text  `, ...target });
        expect(activity).toMatchObject({
          type,
          body: `${type} text`,
          metadata: null,
          actorId: rep.id,
          dealId: target.dealId ?? null,
          companyId: target.companyId ?? null,
          contactId: target.contactId ?? null,
        });
      }
    }
  });

  it("takes occurredAt from the request, and defaults it to now", async () => {
    const past = "2026-01-02T03:04:05.000Z";
    const back = await log(owner, { type: "CALL", body: "Old call", dealId, occurredAt: past });
    expect(back.occurredAt).toBe(past);
    const now = await log(owner, { type: "NOTE", body: "Fresh", dealId });
    expect(Math.abs(Date.now() - new Date(now.occurredAt).getTime())).toBeLessThan(60_000);
  });

  it("ignores the caller's claim about who wrote it: actorId is the verified user", async () => {
    const res = await post(rep, { type: "NOTE", body: "Mine", dealId, actorId: owner.id });
    expect(res.status).toBe(400);
    expect((await log(rep, { type: "NOTE", body: "Mine", dealId })).actorId).toBe(rep.id);
  });

  it.each([
    ["a SYSTEM type", { type: "SYSTEM", body: "x", dealId }],
    ["an unknown type", { type: "TASK", body: "x", dealId }],
    ["an actorId", { type: "NOTE", body: "x", dealId, actorId: randomUUID() }],
    ["an organizationId", { type: "NOTE", body: "x", dealId, organizationId: randomUUID() }],
    ["metadata", { type: "NOTE", body: "x", dealId, metadata: { kind: "x" } }],
    ["no link", { type: "NOTE", body: "x" }],
    ["a blank body", { type: "NOTE", body: "   ", dealId }],
    ["a missing body", { type: "NOTE", dealId }],
    ["a body over 10000 characters", { type: "NOTE", body: "x".repeat(10001), dealId }],
    [
      "a future occurredAt",
      {
        type: "NOTE",
        body: "x",
        dealId,
        occurredAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    ],
    [
      "an occurredAt without an offset",
      { type: "NOTE", body: "x", dealId, occurredAt: "2026-01-01" },
    ],
    ["a non-uuid link", { type: "NOTE", body: "x", dealId: "nope" }],
  ])("rejects %s with 400", async (_label, body) => {
    const res = await post(owner, body);
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(problemCode(res)).toBe("VALIDATION_FAILED");
  });

  it.each([
    ["dealId", "DEAL_NOT_FOUND"],
    ["companyId", "COMPANY_NOT_FOUND"],
    ["contactId", "CONTACT_NOT_FOUND"],
  ])("answers 422 %2$s for an unknown %1$s", async (key, code) => {
    const res = await post(owner, { type: "NOTE", body: "x", [key]: randomUUID() });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(problemCode(res)).toBe(code);
  });

  it("does not leak the body into the database for a refused request", async () => {
    const marker = `refused-${randomUUID()}`;
    await post(owner, { type: "NOTE", body: marker, dealId: randomUUID() }).expect(422);
    const { data } = await getAdminClient().from("activities").select("id").eq("body", marker);
    expect(data).toEqual([]);
  });
});

describe("GET /activities", () => {
  it("requires exactly one of dealId, companyId or contactId", async () => {
    for (const query of ["", `dealId=${dealId}&companyId=${companyId}`, "type=NOTE"]) {
      const res = await api().get(`${url()}?${query}`).set(bearer(owner));
      expect(res.status, query).toBe(400);
      expect(problemCode(res)).toBe("VALIDATION_FAILED");
    }
  });

  it("lists newest first with keyset paging across pages, and filters by type", async () => {
    // An isolated deal so counts are exact.
    const deal = dealSchema.parse(
      (
        await api()
          .post(`${orgUrl()}/deals`)
          .set(bearer(owner))
          .send({ name: "Paging deal", value: "1.00" })
      ).body,
    );
    const stamps = [1, 2, 3, 4, 5].map((day) => `2026-02-0${String(day)}T10:00:00.000Z`);
    const types = ["NOTE", "CALL", "NOTE", "MEETING", "EMAIL"] as const;
    // Insert out of order; two rows share a timestamp to exercise the id tiebreak.
    const created: Activity[] = [];
    for (const index of [2, 0, 4, 1, 3]) {
      created.push(
        await log(owner, {
          type: types[index],
          body: `n${String(index)}`,
          dealId: deal.id,
          occurredAt: stamps[index],
        }),
      );
    }
    await log(owner, { type: "NOTE", body: "tie", dealId: deal.id, occurredAt: stamps[4] });

    const first = await list(owner, `dealId=${deal.id}&limit=4`);
    expect(first.items).toHaveLength(4);
    expect(first.nextCursor).not.toBeNull();
    const second = await list(
      owner,
      `dealId=${deal.id}&limit=4&cursor=${encodeURIComponent(first.nextCursor ?? "")}`,
    );
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();

    const all = [...first.items, ...second.items];
    expect(new Set(all.map((item) => item.id)).size).toBe(6);
    const times = all.map((item) => new Date(item.occurredAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(all[0]?.occurredAt).toBe(stamps[4]);

    const notes = await list(owner, `dealId=${deal.id}&type=NOTE`);
    expect(notes.items.map((item) => item.body).sort()).toEqual(["n0", "n2", "tie"]);
    expect(notes.items.every((item) => item.type === "NOTE")).toBe(true);

    const bad = await api().get(`${url()}?dealId=${deal.id}&cursor=garbage`).set(bearer(owner));
    expect(bad.status).toBe(400);
    expect(created).toHaveLength(5);
  });

  it("filters on the activity's own link only", async () => {
    const onlyCompany = dealSchema.parse(
      (
        await api()
          .post(`${orgUrl()}/deals`)
          .set(bearer(owner))
          .send({ name: "Linked deal", value: "1.00", companyId })
      ).body,
    );
    await log(owner, { type: "NOTE", body: "deal-only", dealId: onlyCompany.id });
    const companyList = await list(owner, `companyId=${companyId}&limit=100`);
    expect(companyList.items.every((item) => item.companyId === companyId)).toBe(true);
    expect(companyList.items.some((item) => item.body === "deal-only")).toBe(false);
  });

  it("includes the SYSTEM activity written by a stage move, and it parses", async () => {
    const deal = dealSchema.parse(
      (
        await api()
          .post(`${orgUrl()}/deals`)
          .set(bearer(owner))
          .send({ name: "Moving deal", value: "5.00" })
      ).body,
    );
    const moved = await api()
      .post(`${orgUrl()}/deals/${deal.id}/move`)
      .set(bearer(rep.id === deal.ownerId ? rep : owner))
      .send({ stageId: wonId, expectedVersion: deal.version });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);

    const page = await list(owner, `dealId=${deal.id}`);
    expect(page.items).toHaveLength(1);
    const [entry] = page.items;
    expect(entry).toMatchObject({
      type: "SYSTEM",
      body: null,
      actorId: owner.id,
      dealId: deal.id,
      metadata: { kind: "deal.stage_changed", fromStageName: "Lead", toStageName: "Won" },
    });
    const systemOnly = await list(owner, `dealId=${deal.id}&type=SYSTEM`);
    expect(systemOnly.items).toHaveLength(1);
  });
});
