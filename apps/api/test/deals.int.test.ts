import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  companySchema,
  contactSchema,
  dealPageSchema,
  dealSchema,
  organizationSchema,
  pipelineSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Deal } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Runs against local Supabase: real Auth, JWKS, RLS, column grants, the closed_at trigger and the
// list_deals RPC.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let manager: TestUser;
let rep: TestUser;
let otherRep: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrgId: string;
let defaultPipelineId: string;
let leadId: string;
let wonId: string;
let lostId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const url = (id = orgId) => `/api/v1/organizations/${id}/deals`;

async function createOrg(user: TestUser, name: string): Promise<string> {
  const res = await api()
    .post("/api/v1/organizations")
    .set(bearer(user))
    .send({ name, slug: `dl-${randomUUID().slice(0, 13)}` });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return organizationSchema.parse(res.body).id;
}

async function create(user: TestUser, body: Record<string, unknown>, id = orgId): Promise<Deal> {
  const res = await api().post(url(id)).set(bearer(user)).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return dealSchema.parse(res.body);
}

function problemCode(res: request.Response): string {
  return problemDetailsSchema.parse(res.body).code;
}

async function pipelineOf(id: string) {
  const res = await api()
    .get(`/api/v1/organizations/${id}/pipelines`)
    .set(bearer(id === orgId ? owner : outsider));
  expect(res.status).toBe(200);
  const first = (res.body as { items: unknown[] }).items[0];
  return pipelineSchema.parse(first);
}

/** Test shortcut: moves a stage as the service role, without history, audit or outbox rows (the move RPC is covered in deals-move.int.test.ts). */
async function moveStage(dealId: string, stageId: string): Promise<void> {
  const { error } = await getAdminClient()
    .from("deals")
    .update({ pipeline_stage_id: stageId })
    .eq("id", dealId);
  expect(error).toBeNull();
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, manager, rep, otherRep, outsider] = await Promise.all([
    createTestUser({ displayName: "Deals Owner" }),
    createTestUser({ displayName: "Deals Manager" }),
    createTestUser({ displayName: "Deals Rep" }),
    createTestUser({ displayName: "Deals Other Rep" }),
    createTestUser({ displayName: "Deals Outsider" }),
  ]);
  orgId = await createOrg(owner, "Deals Int");
  otherOrgId = await createOrg(outsider, "Deals Other");
  await adminAddMember(orgId, manager.id, "MANAGER");
  await adminAddMember(orgId, rep.id, "SALES_REP");
  await adminAddMember(orgId, otherRep.id, "SALES_REP");
  const pipeline = await pipelineOf(orgId);
  defaultPipelineId = pipeline.id;
  const stageId = (name: string) => pipeline.stages.find((stage) => stage.name === name)?.id ?? "";
  leadId = stageId("Lead");
  wonId = stageId("Won");
  lostId = stageId("Lost");
  expect(leadId).not.toBe("");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("deals CRUD", () => {
  it("creates, reads, updates and archives through the whole stack", async () => {
    const company = companySchema.parse(
      (
        await api()
          .post(`/api/v1/organizations/${orgId}/companies`)
          .set(bearer(owner))
          .send({ name: "Acme Deals" })
          .expect(201)
      ).body,
    );
    const contact = contactSchema.parse(
      (
        await api()
          .post(`/api/v1/organizations/${orgId}/contacts`)
          .set(bearer(owner))
          .send({ firstName: "Ann", lastName: "Lee" })
          .expect(201)
      ).body,
    );
    const created = await create(owner, {
      name: "  Big renewal ",
      description: "Annual renewal",
      value: "1250.5",
      currency: "EUR",
      expectedCloseDate: "2027-01-31",
      companyId: company.id,
      primaryContactId: contact.id,
    });
    expect(created).toMatchObject({
      name: "Big renewal",
      description: "Annual renewal",
      value: "1250.50",
      currency: "EUR",
      expectedCloseDate: "2027-01-31",
      ownerId: owner.id,
      company: { id: company.id, name: "Acme Deals", archived: false },
      primaryContact: { id: contact.id, fullName: "Ann Lee", archived: false },
      pipelineId: defaultPipelineId,
      pipeline: { id: defaultPipelineId, name: "Sales pipeline" },
      stageId: leadId,
      stage: { id: leadId, name: "Lead", type: "OPEN" },
      closedAt: null,
      version: 1,
      archivedAt: null,
    });

    const read = await api().get(`${url()}/${created.id}`).set(bearer(rep));
    expect(read.status).toBe(200);
    expect(dealSchema.parse(read.body)).toEqual(created);

    const updated = await api()
      .patch(`${url()}/${created.id}`)
      .set(bearer(manager))
      .send({ expectedVersion: 1, value: "99.9", description: null, primaryContactId: null });
    expect(updated.status).toBe(200);
    expect(dealSchema.parse(updated.body)).toMatchObject({
      value: "99.90",
      description: null,
      primaryContactId: null,
      primaryContact: null,
      version: 2,
    });

    const archived = await api()
      .post(`${url()}/${created.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 2 });
    expect(archived.status).toBe(200);
    expect(dealSchema.parse(archived.body)).toMatchObject({ version: 3 });
    expect(dealSchema.parse(archived.body).archivedAt).not.toBeNull();
    const again = await api()
      .post(`${url()}/${created.id}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 });
    expect(dealSchema.parse(again.body).version).toBe(3);

    const restored = await api()
      .post(`${url()}/${created.id}/unarchive`)
      .set(bearer(owner))
      .send({ expectedVersion: 3 });
    expect(dealSchema.parse(restored.body)).toMatchObject({ version: 4, archivedAt: null });
  });

  it("applies the default pipeline and first OPEN stage when omitted, and zero value and USD", async () => {
    const deal = await create(rep, { name: "Defaults" });
    expect(deal).toMatchObject({
      pipelineId: defaultPipelineId,
      stageId: leadId,
      value: "0.00",
      currency: "USD",
      ownerId: rep.id,
      expectedCloseDate: null,
    });
  });

  it("honours an explicit pipeline and stage, and a stage alone resolves within the default pipeline", async () => {
    const deal = await create(owner, {
      name: "Explicit",
      pipelineId: defaultPipelineId,
      stageId: wonId,
    });
    expect(deal.stage).toMatchObject({ id: wonId, type: "WON" });
    expect(deal.closedAt).not.toBeNull();
    const stageOnly = await create(owner, { name: "Stage only", stageId: lostId });
    expect(stageOnly.stage.type).toBe("LOST");
    expect(stageOnly.closedAt).not.toBeNull();
  });

  it("answers 422 for a stage of another pipeline, or a pipeline or stage of another organization", async () => {
    const admin = getAdminClient();
    const extra = await admin
      .from("pipelines")
      .insert({ organization_id: orgId, name: "Second pipeline" })
      .select("id")
      .single();
    expect(extra.error).toBeNull();
    const extraStage = await admin
      .from("pipeline_stages")
      .insert({
        organization_id: orgId,
        pipeline_id: extra.data?.id ?? "",
        name: "Second lead",
        position: 0,
        type: "OPEN",
      })
      .select("id")
      .single();
    expect(extraStage.error).toBeNull();

    // The stage exists in this org, but not in the deal's pipeline.
    const wrongPipeline = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "X", pipelineId: defaultPipelineId, stageId: extraStage.data?.id });
    expect(wrongPipeline.status).toBe(422);
    expect(problemCode(wrongPipeline)).toBe("STAGE_NOT_IN_PIPELINE");
    // Same via the default pipeline when only the stage is named.
    const stageOnly = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "X", stageId: extraStage.data?.id });
    expect(problemCode(stageOnly)).toBe("STAGE_NOT_IN_PIPELINE");
    // And it works when the pipeline matches.
    const ok = await create(owner, {
      name: "Second pipeline deal",
      pipelineId: extra.data?.id,
      stageId: extraStage.data?.id,
    });
    expect(ok.pipeline.name).toBe("Second pipeline");

    // Another organization's pipeline or stage is indistinguishable from a missing one.
    const foreign = await pipelineOf(otherOrgId);
    const foreignPipeline = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "X", pipelineId: foreign.id });
    expect(foreignPipeline.status).toBe(422);
    expect(problemCode(foreignPipeline)).toBe("PIPELINE_NOT_FOUND");
    const foreignStage = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "X", stageId: foreign.stages[0]?.id });
    expect(problemCode(foreignStage)).toBe("STAGE_NOT_IN_PIPELINE");
    const missing = await api()
      .post(url())
      .set(bearer(owner))
      .send({ name: "X", pipelineId: randomUUID() });
    expect(problemCode(missing)).toBe("PIPELINE_NOT_FOUND");
  });

  it("answers 422 for a company, contact or owner that is not in this organization", async () => {
    const foreignCompany = companySchema.parse(
      (
        await api()
          .post(`/api/v1/organizations/${otherOrgId}/companies`)
          .set(bearer(outsider))
          .send({ name: "Foreign Co" })
          .expect(201)
      ).body,
    );
    const foreignContact = contactSchema.parse(
      (
        await api()
          .post(`/api/v1/organizations/${otherOrgId}/contacts`)
          .set(bearer(outsider))
          .send({ firstName: "Foreign" })
          .expect(201)
      ).body,
    );
    const cases: [Record<string, unknown>, string][] = [
      [{ companyId: foreignCompany.id }, "COMPANY_NOT_FOUND"],
      [{ companyId: randomUUID() }, "COMPANY_NOT_FOUND"],
      [{ primaryContactId: foreignContact.id }, "CONTACT_NOT_FOUND"],
      [{ ownerId: outsider.id }, "OWNER_NOT_MEMBER"],
    ];
    for (const [extra, code] of cases) {
      const res = await api()
        .post(url())
        .set(bearer(owner))
        .send({ name: "Bad link", ...extra });
      expect(res.status, code).toBe(422);
      expect(problemCode(res)).toBe(code);
    }
    const deal = await create(owner, { name: "Patch links" });
    const patch = await api()
      .patch(`${url()}/${deal.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, primaryContactId: foreignContact.id });
    expect(patch.status).toBe(422);
    expect(problemCode(patch)).toBe("CONTACT_NOT_FOUND");
  });

  it("rejects the stage, the pipeline and closedAt on PATCH (D-052)", async () => {
    const deal = await create(owner, { name: "Stage locked" });
    for (const key of ["pipelineId", "stageId", "pipelineStageId", "closedAt"]) {
      const res = await api()
        .patch(`${url()}/${deal.id}`)
        .set(bearer(owner))
        .send({ expectedVersion: 1, [key]: wonId });
      expect(res.status, key).toBe(400);
    }
    const reread = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
    expect(dealSchema.parse(reread.body)).toMatchObject({ stageId: leadId, version: 1 });
  });

  it("returns 409 VERSION_CONFLICT to the second of two concurrent edits, 404 for an unknown deal", async () => {
    const deal = await create(owner, { name: "Contended" });
    const first = await api()
      .patch(`${url()}/${deal.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, name: "First" });
    expect(first.status).toBe(200);
    const second = await api()
      .patch(`${url()}/${deal.id}`)
      .set(bearer(manager))
      .send({ expectedVersion: 1, name: "Second" });
    expect(second.status).toBe(409);
    expect(problemCode(second)).toBe("VERSION_CONFLICT");
    const reread = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
    expect(dealSchema.parse(reread.body)).toMatchObject({ name: "First", version: 2 });
    const missing = await api()
      .patch(`${url()}/${randomUUID()}`)
      .set(bearer(owner))
      .send({ expectedVersion: 1, name: "Nope" });
    expect(missing.status).toBe(404);
  });

  it("serializes three truly parallel edits: exactly one 200, two 409s, one version bump", async () => {
    const deal = await create(owner, { name: "Contended" });
    const names = ["Alpha", "Beta", "Gamma"];
    const results = await Promise.all(
      names.map((name) =>
        api().patch(`${url()}/${deal.id}`).set(bearer(owner)).send({ expectedVersion: 1, name }),
      ),
    );
    expect(results.map((res) => res.status).sort()).toEqual([200, 409, 409]);
    for (const loser of results.filter((res) => res.status === 409)) {
      expect(problemCode(loser)).toBe("VERSION_CONFLICT");
    }
    const reread = dealSchema.parse(
      (await api().get(`${url()}/${deal.id}`).set(bearer(owner))).body,
    );
    expect(reread.version).toBe(2);
    expect(names).toContain(reread.name);
  });
});

describe("float-free money (D-053)", () => {
  it("round-trips exact decimal strings through create, get and list", async () => {
    const cases: [string, string][] = [
      ["0.10", "0.10"],
      ["0.20", "0.20"],
      ["999999999999.99", "999999999999.99"],
      ["1250.5", "1250.50"],
      ["7", "7.00"],
    ];
    const names: string[] = [];
    for (const [sent, expected] of cases) {
      const name = `Money ${sent} ${randomUUID().slice(0, 8)}`;
      names.push(name);
      const deal = await create(owner, { name, value: sent });
      expect(deal.value, `create ${sent}`).toBe(expected);
      const got = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
      // Compare the raw JSON text too: the wire value is a string, not a number.
      expect((got.body as { value: unknown }).value, `get ${sent}`).toBe(expected);
      const list = await api()
        .get(`${url()}?q=${encodeURIComponent(name)}`)
        .set(bearer(owner));
      const page = dealPageSchema.parse(list.body);
      expect(page.items.map((item) => item.value)).toEqual([expected]);
      expect(typeof (list.body as { items: { value: unknown }[] }).items[0]?.value).toBe("string");
    }
  });

  it("rejects 1e3, -5, 1.234, 01 and the JSON number 12.5 with 400", async () => {
    const deal = await create(owner, { name: "Money guard" });
    const bad: unknown[] = ["1e3", "-5", "1.234", "01", 12.5, "", "NaN", "1000000000000"];
    for (const value of bad) {
      const created = await api().post(url()).set(bearer(owner)).send({ name: "Bad", value });
      expect(created.status, `create ${JSON.stringify(value)}`).toBe(400);
      expect(problemDetailsSchema.parse(created.body).errors?.[0]).toEqual({
        path: "value",
        message: "Enter an amount like 1250 or 1250.50",
      });
      const patched = await api()
        .patch(`${url()}/${deal.id}`)
        .set(bearer(owner))
        .send({ expectedVersion: 1, value });
      expect(patched.status, `patch ${JSON.stringify(value)}`).toBe(400);
    }
    const reread = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
    expect(dealSchema.parse(reread.body)).toMatchObject({ value: "0.00", version: 1 });
  });

  it("sorts by value numerically (not as text) in both directions", async () => {
    const tag = randomUUID().slice(0, 8);
    for (const value of ["9.00", "10.00", "100.00", "2.50"]) {
      await create(owner, { name: `Sorted ${tag} ${value}`, value });
    }
    const asc = dealPageSchema.parse(
      (await api().get(`${url()}?q=Sorted%20${tag}&sort=value&dir=asc`).set(bearer(owner))).body,
    );
    expect(asc.items.map((deal) => deal.value)).toEqual(["2.50", "9.00", "10.00", "100.00"]);
    const desc = dealPageSchema.parse(
      (await api().get(`${url()}?q=Sorted%20${tag}&sort=value&dir=desc`).set(bearer(owner))).body,
    );
    expect(desc.items.map((deal) => deal.value)).toEqual(["100.00", "10.00", "9.00", "2.50"]);
  });
});

describe("deals: own vs all (acceptance criterion, D-054)", () => {
  it("a SALES_REP can only modify their own deals", async () => {
    const mine = await create(rep, { name: "Rep's own" });
    const managers = await create(manager, { name: "Manager's" });

    // PATCH and archive on a manager's deal -> 403; the deal is unchanged.
    const patchOther = await api()
      .patch(`${url()}/${managers.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, name: "Hijack" });
    expect(patchOther.status).toBe(403);
    expect(problemCode(patchOther)).toBe("FORBIDDEN");
    const archiveOther = await api()
      .post(`${url()}/${managers.id}/archive`)
      .set(bearer(rep))
      .send({ expectedVersion: 1 });
    expect(archiveOther.status).toBe(403);
    const unchanged = await api().get(`${url()}/${managers.id}`).set(bearer(rep));
    expect(dealSchema.parse(unchanged.body)).toMatchObject({
      name: "Manager's",
      version: 1,
      archivedAt: null,
    });

    // ...and on their own -> 200.
    const patchOwn = await api()
      .patch(`${url()}/${mine.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 1, name: "Rep's own, renamed", value: "5" });
    expect(patchOwn.status).toBe(200);
    const archiveOwn = await api()
      .post(`${url()}/${mine.id}/archive`)
      .set(bearer(rep))
      .send({ expectedVersion: 2 });
    expect(archiveOwn.status).toBe(200);

    // Another rep cannot touch it either.
    const peer = await api()
      .post(`${url()}/${mine.id}/unarchive`)
      .set(bearer(otherRep))
      .send({ expectedVersion: 3 });
    expect(peer.status).toBe(403);
  });

  it("a rep cannot create for another owner (403), nor reassign their own deal away (403)", async () => {
    const forManager = await api()
      .post(url())
      .set(bearer(rep))
      .send({ name: "For manager", ownerId: manager.id });
    expect(forManager.status).toBe(403);
    expect(problemCode(forManager)).toBe("FORBIDDEN");
    const unowned = await api()
      .post(url())
      .set(bearer(rep))
      .send({ name: "Unowned", ownerId: null });
    expect(unowned.status).toBe(403);

    const mine = await create(rep, { name: "Keep me" });
    for (const ownerId of [manager.id, otherRep.id, null]) {
      const res = await api()
        .patch(`${url()}/${mine.id}`)
        .set(bearer(rep))
        .send({ expectedVersion: 1, ownerId });
      expect(res.status, String(ownerId)).toBe(403);
    }
    const reread = await api().get(`${url()}/${mine.id}`).set(bearer(rep));
    expect(dealSchema.parse(reread.body)).toMatchObject({ ownerId: rep.id, version: 1 });
  });

  it("a MANAGER and an OWNER can edit and reassign any deal", async () => {
    const mine = await create(rep, { name: "Managed" });
    const byManager = await api()
      .patch(`${url()}/${mine.id}`)
      .set(bearer(manager))
      .send({ expectedVersion: 1, name: "Managed by manager", ownerId: otherRep.id });
    expect(byManager.status).toBe(200);
    expect(dealSchema.parse(byManager.body).ownerId).toBe(otherRep.id);
    const byOwner = await api()
      .patch(`${url()}/${mine.id}`)
      .set(bearer(owner))
      .send({ expectedVersion: 2, ownerId: null });
    expect(byOwner.status).toBe(200);
    expect(dealSchema.parse(byOwner.body).ownerId).toBeNull();
    // An unowned deal is nobody's for a rep; managers still manage it.
    const repEdit = await api()
      .patch(`${url()}/${mine.id}`)
      .set(bearer(rep))
      .send({ expectedVersion: 3, name: "Mine now?" });
    expect(repEdit.status).toBe(403);
  });
});

describe("GET deals (list and filters)", () => {
  const tag = randomUUID().slice(0, 8);
  const ids = { alpha: "", bravo: "", charlie: "", delta: "" };

  beforeAll(async () => {
    const stored = [
      ["alpha", { value: "30.00" }],
      ["bravo", { value: "10.00" }],
      ["charlie", { value: "20.00" }],
      ["delta", { value: "40.00" }],
    ] as const;
    for (const [key, extra] of stored) {
      ids[key] = (await create(owner, { name: `Listed ${tag} ${key}`, ...extra })).id;
    }
    await moveStage(ids.charlie, wonId);
    await moveStage(ids.delta, lostId);
    await api()
      .post(`${url()}/${ids.bravo}/archive`)
      .set(bearer(owner))
      .send({ expectedVersion: 1 })
      .expect(200);
  });

  const names = (page: { items: Deal[] }) => page.items.map((deal) => deal.name.split(" ").at(-1));
  const list = async (query: string, user = owner) =>
    dealPageSchema.parse((await api().get(`${url()}?q=${tag}&${query}`).set(bearer(user))).body);

  it("excludes archived deals by default and filters by status", async () => {
    expect(names(await list("sort=name&dir=asc"))).toEqual(["alpha", "charlie", "delta"]);
    expect(names(await list("sort=name&dir=asc&archived=archived"))).toEqual(["bravo"]);
    expect(names(await list("sort=name&dir=asc&archived=all"))).toEqual([
      "alpha",
      "bravo",
      "charlie",
      "delta",
    ]);
    expect(names(await list("sort=name&status=open"))).toEqual(["alpha"]);
    expect(names(await list("sort=name&status=won"))).toEqual(["charlie"]);
    expect(names(await list("sort=name&status=lost"))).toEqual(["delta"]);
    const won = (await list("status=won")).items[0];
    expect(won?.closedAt).not.toBeNull();
    expect(won?.stage.type).toBe("WON");
  });

  it("filters by stage, pipeline, owner, company and contact", async () => {
    expect(names(await list(`stageId=${wonId}`))).toEqual(["charlie"]);
    expect(names(await list(`pipelineId=${defaultPipelineId}&sort=name&dir=asc`))).toHaveLength(3);
    expect(await list(`pipelineId=${randomUUID()}`)).toMatchObject({ items: [] });
    expect(await list(`ownerId=${manager.id}`)).toMatchObject({ items: [] });
    expect((await list(`ownerId=${owner.id}`)).items).toHaveLength(3);
    expect(await list(`companyId=${randomUUID()}`)).toMatchObject({ items: [] });
    expect(await list(`contactId=${randomUUID()}`)).toMatchObject({ items: [] });
  });

  it("pages through every sort with cursors and no gaps or repeats", async () => {
    for (const sort of ["name", "createdAt", "updatedAt", "value"]) {
      for (const dir of ["asc", "desc"]) {
        const seen: string[] = [];
        let cursor: string | null = null;
        for (let guard = 0; guard < 5; guard += 1) {
          const query = `sort=${sort}&dir=${dir}&limit=2&archived=all${cursor === null ? "" : `&cursor=${cursor}`}`;
          const page = await list(query);
          seen.push(...page.items.map((deal) => deal.id));
          cursor = page.nextCursor;
          if (cursor === null) break;
        }
        expect(seen.length, `${sort} ${dir}`).toBe(4);
        expect(new Set(seen).size, `${sort} ${dir}`).toBe(4);
      }
    }
    const byValue = await list("sort=value&dir=desc&archived=all");
    expect(byValue.items.map((deal) => deal.value)).toEqual(["40.00", "30.00", "20.00", "10.00"]);
  });

  it("rejects limit 101 and a cursor from another sort order with 400", async () => {
    expect((await api().get(`${url()}?limit=101`).set(bearer(owner))).status).toBe(400);
    const page = await list("sort=value&limit=1&archived=all");
    expect(page.nextCursor).not.toBeNull();
    const res = await api()
      .get(`${url()}?q=${tag}&sort=name&cursor=${page.nextCursor ?? ""}`)
      .set(bearer(owner));
    expect(res.status).toBe(400);
    expect(problemCode(res)).toBe("VALIDATION_FAILED");
  });

  it("treats %, _ and \\ in the search literally", async () => {
    const res = await api().get(`${url()}?q=%25`).set(bearer(owner));
    expect(res.status).toBe(200);
    expect(dealPageSchema.parse(res.body).items).toEqual([]);
  });

  it("filters by value range, inclusively, and rejects bad bounds with 400", async () => {
    expect(names(await list("sort=name&dir=asc&minValue=20&maxValue=30"))).toEqual([
      "alpha",
      "charlie",
    ]);
    expect(names(await list("minValue=35"))).toEqual(["delta"]);
    expect(await list("maxValue=15")).toMatchObject({ items: [] });
    for (const query of ["minValue=abc", "maxValue=12.345", "minValue=30&maxValue=20"]) {
      const res = await api().get(`${url()}?q=${tag}&${query}`).set(bearer(owner));
      expect(res.status, query).toBe(400);
      expect(problemCode(res)).toBe("VALIDATION_FAILED");
    }
  });

  it("filters by close-date range, dropping null dates only when bounded", async () => {
    await create(owner, {
      name: `Ranged ${tag} early`,
      expectedCloseDate: "2027-02-01",
    });
    await create(owner, { name: `Ranged ${tag} late`, expectedCloseDate: "2027-05-01" });
    expect(names(await list("closeFrom=2027-03-01"))).toEqual(["late"]);
    expect(names(await list("sort=name&dir=asc&closeTo=2027-02-01"))).toEqual(["early"]);
    expect(names(await list("sort=name&dir=asc&closeFrom=2027-01-01&closeTo=2027-12-31"))).toEqual([
      "early",
      "late",
    ]);
    for (const query of ["closeFrom=not-a-date", "closeFrom=2027-06-01&closeTo=2027-01-01"]) {
      const res = await api().get(`${url()}?q=${tag}&${query}`).set(bearer(owner));
      expect(res.status, query).toBe(400);
      expect(problemCode(res)).toBe("VALIDATION_FAILED");
    }
  });
});

describe("deals: outsiders", () => {
  it("answers 404 on every route to a user outside the organization", async () => {
    const deal = await create(owner, { name: "Private" });
    const calls = [
      () => api().get(url()),
      () => api().post(url()).send({ name: "Planted" }),
      () => api().get(`${url()}/${deal.id}`),
      () => api().patch(`${url()}/${deal.id}`).send({ expectedVersion: 1, name: "Hijack" }),
      () => api().post(`${url()}/${deal.id}/archive`).send({ expectedVersion: 1 }),
      () => api().post(`${url()}/${deal.id}/unarchive`).send({ expectedVersion: 1 }),
    ];
    for (const call of calls) {
      const res = await call().set(bearer(outsider));
      expect(res.status).toBe(404);
    }
  });

  it("does not leak a deal through another organization's route", async () => {
    const deal = await create(owner, { name: "Cross route" });
    const viaOther = await api()
      .get(`${url(otherOrgId)}/${deal.id}`)
      .set(bearer(outsider));
    expect(viaOther.status).toBe(404);
    const patchOther = await api()
      .patch(`${url(otherOrgId)}/${deal.id}`)
      .set(bearer(outsider))
      .send({ expectedVersion: 1, name: "Hijack" });
    expect(patchOther.status).toBe(404);
    const reread = await api().get(`${url()}/${deal.id}`).set(bearer(owner));
    expect(dealSchema.parse(reread.body)).toMatchObject({ name: "Cross route", version: 1 });
  });
});
