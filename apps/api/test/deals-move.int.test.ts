import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  dealSchema,
  dealStageChangedEventSchema,
  organizationSchema,
  pipelineSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Deal } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// CRM-024 against local Supabase: real Auth, the move_deal_to_stage RPC (security definer), the
// history/audit/outbox tables and the row lock that serializes concurrent moves.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let manager: TestUser;
let rep: TestUser;
let orgId: string;
let otherPipelineStageId: string;
let leadId: string;
let qualifiedId: string;
let wonId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const url = () => `/api/v1/organizations/${orgId}/deals`;

function problemCode(res: request.Response): string {
  return problemDetailsSchema.parse(res.body).code;
}

async function createDeal(user: TestUser, body: Record<string, unknown> = {}): Promise<Deal> {
  const res = await api()
    .post(url())
    .set(bearer(user))
    .send({ name: "Move me", value: "1250.50", ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return dealSchema.parse(res.body);
}

function move(user: TestUser, deal: { id: string }, stageId: string, expectedVersion: number) {
  return api()
    .post(`${url()}/${deal.id}/move`)
    .set(bearer(user))
    .send({ stageId, expectedVersion });
}

async function rowCounts(dealId: string) {
  const admin = getAdminClient();
  const [history, audit, outbox] = await Promise.all([
    admin
      .from("deal_stage_history")
      .select("id", { count: "exact", head: true })
      .eq("deal_id", dealId),
    // Stage moves only: the insert itself writes a separate deal.created row (CRM-033).
    admin
      .from("audit_events")
      .select("id", { count: "exact", head: true })
      .eq("entity_id", dealId)
      .eq("action", "deal.stage_changed"),
    admin
      .from("outbox_events")
      .select("id", { count: "exact", head: true })
      .eq("aggregate_id", dealId),
  ]);
  return { history: history.count, audit: audit.count, outbox: outbox.count };
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, manager, rep] = await Promise.all([
    createTestUser({ displayName: "Move Owner" }),
    createTestUser({ displayName: "Move Manager" }),
    createTestUser({ displayName: "Move Rep" }),
  ]);
  const created = await api()
    .post("/api/v1/organizations")
    .set(bearer(owner))
    .send({ name: "Deals Move", slug: `mv-${randomUUID().slice(0, 13)}` });
  expect(created.status).toBe(201);
  orgId = organizationSchema.parse(created.body).id;
  await adminAddMember(orgId, manager.id, "MANAGER");
  await adminAddMember(orgId, rep.id, "SALES_REP");
  const pipelines = await api().get(`/api/v1/organizations/${orgId}/pipelines`).set(bearer(owner));
  const pipeline = pipelineSchema.parse((pipelines.body as { items: unknown[] }).items[0]);
  const stageId = (name: string) => pipeline.stages.find((stage) => stage.name === name)?.id ?? "";
  [leadId, qualifiedId, wonId] = [stageId("Lead"), stageId("Qualified"), stageId("Won")];
  expect(leadId).not.toBe("");

  // A second pipeline with its own stage, created as the table owner (no client API yet).
  const admin = getAdminClient();
  const other = await admin
    .from("pipelines")
    .insert({ organization_id: orgId, name: "Other pipeline" })
    .select("id")
    .single();
  expect(other.error).toBeNull();
  const otherStage = await admin
    .from("pipeline_stages")
    .insert({
      organization_id: orgId,
      pipeline_id: other.data?.id ?? "",
      name: "Other lead",
      position: 0,
      type: "OPEN",
    })
    .select("id")
    .single();
  expect(otherStage.error).toBeNull();
  otherPipelineStageId = otherStage.data?.id ?? "";
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("POST /deals/:dealId/move", () => {
  it("moves the deal: 200 with the new stage and version, closedAt for WON, one row in each table", async () => {
    const deal = await createDeal(rep);
    const res = await move(rep, deal, wonId, deal.version);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const moved = dealSchema.parse(res.body);
    expect(moved).toMatchObject({
      stageId: wonId,
      stage: { type: "WON" },
      version: deal.version + 1,
      value: "1250.50",
    });
    expect(moved.closedAt).not.toBeNull();
    expect(await rowCounts(deal.id)).toEqual({ history: 1, audit: 1, outbox: 1 });

    // And back to an OPEN stage clears closedAt.
    const back = await move(manager, deal, qualifiedId, moved.version);
    expect(back.status).toBe(200);
    expect(dealSchema.parse(back.body)).toMatchObject({ stageId: qualifiedId, closedAt: null });
    expect(await rowCounts(deal.id)).toEqual({ history: 2, audit: 2, outbox: 2 });
  });

  it("writes an outbox payload that parses with dealStageChangedEventSchema", async () => {
    const deal = await createDeal(manager);
    await move(manager, deal, wonId, deal.version).expect(200);
    const { data, error } = await getAdminClient()
      .from("outbox_events")
      .select("event_type, aggregate_type, payload, published_at, attempts")
      .eq("aggregate_id", deal.id)
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      event_type: "deal.stage_changed",
      aggregate_type: "deal",
      published_at: null,
      attempts: 0,
    });
    const event = dealStageChangedEventSchema.parse(data?.payload);
    expect(event).toMatchObject({
      organizationId: orgId,
      dealId: deal.id,
      pipelineId: deal.pipelineId,
      fromStageId: leadId,
      toStageId: wonId,
      fromStageType: "OPEN",
      toStageType: "WON",
      actorId: manager.id,
      dealVersion: deal.version + 1,
    });
    // D-053: amounts never ride the outbox. Assert on keys, not substrings: UUIDs are
    // hex and timestamps are digits, so either could coincidentally contain "1250".
    for (const key of ["value", "amount", "currency", "expectedCloseDate", "closedAt"]) {
      expect(data?.payload, `outbox payload must not carry ${key}`).not.toHaveProperty(key);
    }
  });

  it("is idempotent for the current stage, but a stale version still conflicts", async () => {
    const deal = await createDeal(rep);
    const same = await move(rep, deal, leadId, deal.version);
    expect(same.status).toBe(200);
    expect(dealSchema.parse(same.body).version).toBe(deal.version);
    expect(await rowCounts(deal.id)).toEqual({ history: 0, audit: 0, outbox: 0 });
    const stale = await move(rep, deal, leadId, deal.version + 5);
    expect(stale.status).toBe(409);
    expect(problemCode(stale)).toBe("VERSION_CONFLICT");
  });

  it("409 VERSION_CONFLICT for a stale version, writing nothing", async () => {
    const deal = await createDeal(rep);
    await move(rep, deal, qualifiedId, deal.version).expect(200);
    const stale = await move(rep, deal, wonId, deal.version);
    expect(stale.status).toBe(409);
    expect(problemCode(stale)).toBe("VERSION_CONFLICT");
    expect(await rowCounts(deal.id)).toEqual({ history: 1, audit: 1, outbox: 1 });
  });

  it("409 DEAL_ARCHIVED for an archived deal", async () => {
    const deal = await createDeal(rep);
    const archived = await api()
      .post(`${url()}/${deal.id}/archive`)
      .set(bearer(rep))
      .send({ expectedVersion: deal.version });
    expect(archived.status).toBe(200);
    const res = await move(rep, deal, qualifiedId, dealSchema.parse(archived.body).version);
    expect(res.status).toBe(409);
    expect(problemCode(res)).toBe("DEAL_ARCHIVED");
  });

  it("422 STAGE_NOT_IN_PIPELINE for another pipeline's stage or an unknown stage", async () => {
    const deal = await createDeal(rep);
    for (const stageId of [otherPipelineStageId, randomUUID()]) {
      const res = await move(rep, deal, stageId, deal.version);
      expect(res.status).toBe(422);
      expect(problemCode(res)).toBe("STAGE_NOT_IN_PIPELINE");
    }
    expect(await rowCounts(deal.id)).toEqual({ history: 0, audit: 0, outbox: 0 });
  });

  it("400 for an extra key, a bad uuid and a missing version", async () => {
    const deal = await createDeal(rep);
    const bodies = [
      { stageId: qualifiedId, expectedVersion: deal.version, pipelineId: randomUUID() },
      { stageId: "nope", expectedVersion: deal.version },
      { stageId: qualifiedId },
    ];
    for (const body of bodies) {
      const res = await api().post(`${url()}/${deal.id}/move`).set(bearer(rep)).send(body);
      expect(res.status).toBe(400);
    }
  });

  it("403 for a rep on a manager's deal, 404 for an unknown deal", async () => {
    const theirs = await createDeal(manager);
    const forbidden = await move(rep, theirs, qualifiedId, theirs.version);
    expect(forbidden.status).toBe(403);
    expect(problemCode(forbidden)).toBe("FORBIDDEN");
    const unknown = await move(rep, { id: randomUUID() }, qualifiedId, 1);
    expect(unknown.status).toBe(404);
    expect(await rowCounts(theirs.id)).toEqual({ history: 0, audit: 0, outbox: 0 });
  });

  it("serializes concurrent moves with the same expectedVersion: one wins, one 409, one history row", async () => {
    const deal = await createDeal(rep);
    const [a, b] = await Promise.all([
      move(rep, deal, qualifiedId, deal.version),
      move(manager, deal, wonId, deal.version),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    expect(problemCode(loser)).toBe("VERSION_CONFLICT");
    expect(await rowCounts(deal.id)).toEqual({ history: 1, audit: 1, outbox: 1 });
    const reread = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
    expect(dealSchema.parse(reread.body).version).toBe(deal.version + 1);
  });

  it("serializes a mixed move + update + archive race: one wins, two 409s, coherent data", async () => {
    const deal = await createDeal(rep, { name: "Before" });
    const [moved, updated, archived] = await Promise.all([
      move(rep, deal, qualifiedId, deal.version),
      api()
        .patch(`${url()}/${deal.id}`)
        .set(bearer(rep))
        .send({ expectedVersion: deal.version, name: "After" }),
      api().post(`${url()}/${deal.id}/archive`).set(bearer(rep)).send({
        expectedVersion: deal.version,
      }),
    ]);
    expect([moved.status, updated.status, archived.status].sort()).toEqual([200, 409, 409]);
    // Losers disagree on versions — except a move issued after the archive won, which the
    // RPC refuses as archived before it ever checks the version.
    for (const loser of [moved, updated, archived].filter((res) => res.status === 409)) {
      expect(["VERSION_CONFLICT", "DEAL_ARCHIVED"]).toContain(problemCode(loser));
    }
    const reread = dealSchema.parse(
      (await api().get(`${url()}/${deal.id}`).set(bearer(owner))).body,
    );
    expect(reread.version).toBe(deal.version + 1);
    // Exactly one effect landed: moved (new stage + one history row, untouched name),
    // renamed (no history), or archived — never a blend.
    const effects = [
      reread.stageId === qualifiedId && reread.name === "Before" && reread.archivedAt === null,
      reread.stageId === deal.stageId && reread.name === "After" && reread.archivedAt === null,
      reread.archivedAt !== null && reread.name === "Before",
    ].filter(Boolean);
    expect(effects).toHaveLength(1);
    const counts = await rowCounts(deal.id);
    expect(counts.history).toBe(reread.stageId === qualifiedId ? 1 : 0);
  });

  it("a PATCH still cannot change the stage (D-052)", async () => {
    const deal = await createDeal(rep);
    const res = await api()
      .patch(`${url()}/${deal.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: deal.version, stageId: wonId });
    expect(res.status).toBe(400);
  });
  it("a move invalidates an open edit form: PATCH with the pre-move version is 409, data unchanged", async () => {
    const deal = await createDeal(rep, { name: "Before" });
    const moved = await move(rep, deal, qualifiedId, deal.version);
    expect(moved.status).toBe(200);
    const stale = await api()
      .patch(`${url()}/${deal.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: deal.version, name: "After" });
    expect(stale.status).toBe(409);
    expect(problemCode(stale)).toBe("VERSION_CONFLICT");
    const reread = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
    expect(dealSchema.parse(reread.body)).toMatchObject({
      name: "Before",
      stageId: qualifiedId,
      version: deal.version + 1,
    });
  });

  it("a no-op move does not bump the version, so a PATCH with the same version succeeds", async () => {
    const deal = await createDeal(rep, { name: "Same" });
    const noop = await move(rep, deal, deal.stageId, deal.version);
    expect(noop.status).toBe(200);
    expect(dealSchema.parse(noop.body).version).toBe(deal.version);
    const patched = await api()
      .patch(`${url()}/${deal.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: deal.version, name: "Renamed" });
    expect(patched.status).toBe(200);
    expect(dealSchema.parse(patched.body)).toMatchObject({
      name: "Renamed",
      version: deal.version + 1,
    });
  });

  it("a stale archive and a stale unarchive are 409 and change nothing", async () => {
    const deal = await createDeal(rep);
    const renamed = await api()
      .patch(`${url()}/${deal.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: deal.version, name: "Edited elsewhere" });
    expect(renamed.status).toBe(200);

    const staleArchive = await api()
      .post(`${url()}/${deal.id}/archive`)
      .set(bearer(rep))
      .send({ expectedVersion: deal.version });
    expect(staleArchive.status).toBe(409);
    expect(problemCode(staleArchive)).toBe("VERSION_CONFLICT");
    const afterArchive = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
    expect(dealSchema.parse(afterArchive.body)).toMatchObject({
      archivedAt: null,
      version: deal.version + 1,
    });

    const archived = await api()
      .post(`${url()}/${deal.id}/archive`)
      .set(bearer(rep))
      .send({ expectedVersion: deal.version + 1 });
    expect(archived.status).toBe(200);
    const archivedVersion = dealSchema.parse(archived.body).version;

    const staleUnarchive = await api()
      .post(`${url()}/${deal.id}/unarchive`)
      .set(bearer(rep))
      .send({ expectedVersion: deal.version + 1 });
    expect(staleUnarchive.status).toBe(409);
    expect(problemCode(staleUnarchive)).toBe("VERSION_CONFLICT");
    const afterUnarchive = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
    const still = dealSchema.parse(afterUnarchive.body);
    expect(still.archivedAt).not.toBeNull();
    expect(still.version).toBe(archivedVersion);
  });
});
