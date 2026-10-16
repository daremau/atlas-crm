import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestOrg, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { pipelinePageSchema, pipelineSchema, problemDetailsSchema } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Runs against local Supabase: real Auth, RLS, and the default pipeline made by create_organization.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let rep: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrgId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const url = (id = orgId) => `/api/v1/organizations/${id}/pipelines`;

const DEFAULT_STAGES = [
  { name: "Lead", position: 0, type: "OPEN" },
  { name: "Qualified", position: 1, type: "OPEN" },
  { name: "Proposal", position: 2, type: "OPEN" },
  { name: "Negotiation", position: 3, type: "OPEN" },
  { name: "Won", position: 4, type: "WON" },
  { name: "Lost", position: 5, type: "LOST" },
];

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, rep, outsider] = await Promise.all([
    createTestUser({ displayName: "Pipelines Owner" }),
    createTestUser({ displayName: "Pipelines Rep" }),
    createTestUser({ displayName: "Pipelines Outsider" }),
  ]);
  [orgId, otherOrgId] = (
    await Promise.all([
      createTestOrg(owner, { name: "Pipelines Int" }),
      createTestOrg(outsider, { name: "Pipelines Other" }),
    ])
  ).map((org) => org.id) as [string, string];
  await adminAddMember(orgId, rep.id, "SALES_REP");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("pipelines", () => {
  it("a new organization has exactly one default Sales pipeline with six ordered stages", async () => {
    const res = await api().get(url()).set(bearer(owner));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const page = pipelinePageSchema.parse(res.body);
    expect(page.nextCursor).toBeNull();
    expect(page.items).toHaveLength(1);
    const [pipeline] = page.items;
    expect(pipeline).toMatchObject({ name: "Sales pipeline", isDefault: true });
    expect(pipeline?.stages.map(({ name, position, type }) => ({ name, position, type }))).toEqual(
      DEFAULT_STAGES,
    );
  });

  it("any member (a sales rep) can read it, and GET /:pipelineId returns the same pipeline", async () => {
    const list = pipelinePageSchema.parse((await api().get(url()).set(bearer(rep))).body);
    const id = list.items[0]?.id ?? "";
    const res = await api().get(`${url()}/${id}`).set(bearer(rep));
    expect(res.status).toBe(200);
    expect(pipelineSchema.parse(res.body)).toEqual(list.items[0]);
  });

  it("an outsider gets 404 for the list and for another organization's pipeline id", async () => {
    const own = pipelinePageSchema.parse((await api().get(url()).set(bearer(owner))).body);
    const pipelineId = own.items[0]?.id ?? "";
    const list = await api().get(url()).set(bearer(outsider));
    expect(list.status).toBe(404);
    const byId = await api().get(`${url()}/${pipelineId}`).set(bearer(outsider));
    expect(byId.status).toBe(404);
    // Even for a member of another org, the route org decides: A's pipeline id under B's org.
    const crossed = await api()
      .get(`${url(otherOrgId)}/${pipelineId}`)
      .set(bearer(outsider));
    expect(crossed.status).toBe(404);
    expect(problemDetailsSchema.parse(crossed.body).code).toBe("NOT_FOUND");
  });

  it("an unknown or malformed pipeline id is 404 / 400", async () => {
    expect((await api().get(`${url()}/${randomUUID()}`).set(bearer(owner))).status).toBe(404);
    expect((await api().get(`${url()}/nope`).set(bearer(owner))).status).toBe(400);
  });

  it("limit above the maximum is a 400; a garbage cursor is a 400; limit 1 pages cleanly", async () => {
    expect((await api().get(`${url()}?limit=101`).set(bearer(owner))).status).toBe(400);
    expect((await api().get(`${url()}?cursor=garbage`).set(bearer(owner))).status).toBe(400);
    const res = await api().get(`${url()}?limit=1`).set(bearer(owner));
    expect(res.status).toBe(200);
    expect(pipelinePageSchema.parse(res.body).nextCursor).toBeNull();
  });

  it("requires authentication", async () => {
    expect((await api().get(url())).status).toBe(401);
  });
});
