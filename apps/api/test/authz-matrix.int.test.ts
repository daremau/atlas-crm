import { randomUUID } from "node:crypto";
import request from "supertest";
import type { Test as SuperTest } from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminAddMember, cleanupTestUsers, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  ROLES,
  capabilitiesFor,
  dealSchema,
  taskSchema,
  hasCapability,
  organizationMembershipSchema,
  organizationSchema,
  pipelineSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Capability, Role } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Endpoint x role matrix against real Supabase. Every org-scoped endpoint is probed by all four
// roles plus an outsider. Allowed callers must reach the handler (2xx, or the expected domain
// 4xx for a probe that targets a record that does not exist); denied roles get 403 FORBIDDEN;
// the outsider gets 404 exactly as for an unknown organization.
loadEnvFileIfPresent();
const config = loadApiConfig();

type Caller = Role | "OUTSIDER";

interface Probe {
  name: string;
  /** A single capability, or an any-of list (D-054). */
  capability: Capability | readonly Capability[];
  /** Explicit expectation: which roles may reach the handler. Cross-checked with `hasCapability`. */
  allowed: Record<Role, boolean>;
  /** Status an allowed caller gets for this probe. */
  allowedStatus: number;
  send: (orgId: string, user: TestUser, seq: number) => SuperTest;
}

const yes = true;
const no = false;
const EVERYONE = { OWNER: yes, ADMIN: yes, MANAGER: yes, SALES_REP: yes } as const;
const MANAGERS_ONLY = { OWNER: yes, ADMIN: yes, MANAGER: no, SALES_REP: no } as const;
const AUDIT_READERS = { OWNER: yes, ADMIN: yes, MANAGER: yes, SALES_REP: no } as const;
const AUTOMATION_MANAGERS = { OWNER: yes, ADMIN: yes, MANAGER: no, SALES_REP: no } as const;

let app: NestExpressApplication;
let orgId: string;
const users = {} as Record<Caller, TestUser>;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const base = (id: string) => `/api/v1/organizations/${id}`;

const PROBES: Probe[] = [
  {
    name: "GET /organizations/:orgId",
    capability: "organization.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) => api().get(base(id)).set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/me",
    capability: "organization.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/me`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/pipelines",
    capability: "organization.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/pipelines`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/pipelines/:pipelineId",
    capability: "organization.read",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .get(`${base(id)}/pipelines/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/search",
    capability: "organization.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/search`)
        .query({ q: "probe" })
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/dashboard",
    capability: "organization.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/dashboard`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/audit-events",
    capability: "audit.read",
    allowed: AUDIT_READERS,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/audit-events`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/members",
    capability: "members.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/members`)
        .set(bearer(user)),
  },
  {
    // The target is not a member, so an allowed caller reaches the RPC and gets MEMBER_NOT_FOUND.
    name: "PATCH /organizations/:orgId/members/:userId",
    capability: "members.manage",
    allowed: MANAGERS_ONLY,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .patch(`${base(id)}/members/${randomUUID()}`)
        .set(bearer(user))
        .send({ role: "MANAGER" }),
  },
  {
    name: "DELETE /organizations/:orgId/members/:userId",
    capability: "members.manage",
    allowed: MANAGERS_ONLY,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .delete(`${base(id)}/members/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/invitations",
    capability: "members.manage",
    allowed: MANAGERS_ONLY,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/invitations`)
        .set(bearer(user)),
  },
  {
    name: "POST /organizations/:orgId/invitations",
    capability: "members.manage",
    allowed: MANAGERS_ONLY,
    allowedStatus: 201,
    send: (id, user, seq) =>
      api()
        .post(`${base(id)}/invitations`)
        .set(bearer(user))
        .send({ email: `matrix-${randomUUID()}-${String(seq)}@example.com`, role: "SALES_REP" }),
  },
  {
    name: "DELETE /organizations/:orgId/invitations/:invitationId",
    capability: "members.manage",
    allowed: MANAGERS_ONLY,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .delete(`${base(id)}/invitations/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/companies",
    capability: "companies.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/companies`)
        .set(bearer(user)),
  },
  {
    name: "POST /organizations/:orgId/companies",
    capability: "companies.write",
    allowed: EVERYONE,
    allowedStatus: 201,
    send: (id, user, seq) =>
      api()
        .post(`${base(id)}/companies`)
        .set(bearer(user))
        .send({ name: `Matrix Co ${String(seq)}` }),
  },
  {
    // The contact does not exist, so an allowed caller reaches the handler and gets a 404.
    name: "GET /organizations/:orgId/companies/:companyId",
    capability: "companies.read",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .get(`${base(id)}/companies/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "PATCH /organizations/:orgId/companies/:companyId",
    capability: "companies.write",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .patch(`${base(id)}/companies/${randomUUID()}`)
        .set(bearer(user))
        .send({ expectedVersion: 1, name: "Renamed" }),
  },
  {
    name: "POST /organizations/:orgId/companies/:companyId/archive",
    capability: "companies.write",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/companies/${randomUUID()}/archive`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "POST /organizations/:orgId/companies/:companyId/unarchive",
    capability: "companies.write",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/companies/${randomUUID()}/unarchive`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "GET /organizations/:orgId/activities",
    capability: "activities.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/activities?dealId=${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    // The deal does not exist, so an allowed caller reaches the handler and gets a 422.
    name: "POST /organizations/:orgId/activities",
    capability: "activities.write",
    allowed: EVERYONE,
    allowedStatus: 422,
    send: (id, user) =>
      api()
        .post(`${base(id)}/activities`)
        .set(bearer(user))
        .send({ type: "NOTE", body: "Matrix note", dealId: randomUUID() }),
  },
  {
    name: "GET /organizations/:orgId/contacts",
    capability: "contacts.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/contacts`)
        .set(bearer(user)),
  },
  {
    name: "POST /organizations/:orgId/contacts",
    capability: "contacts.write",
    allowed: EVERYONE,
    allowedStatus: 201,
    send: (id, user, seq) =>
      api()
        .post(`${base(id)}/contacts`)
        .set(bearer(user))
        .send({ firstName: `Matrix Contact ${String(seq)}` }),
  },
  {
    // The contact does not exist, so an allowed caller reaches the handler and gets a 404.
    name: "GET /organizations/:orgId/contacts/:contactId",
    capability: "contacts.read",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .get(`${base(id)}/contacts/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "PATCH /organizations/:orgId/contacts/:contactId",
    capability: "contacts.write",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .patch(`${base(id)}/contacts/${randomUUID()}`)
        .set(bearer(user))
        .send({ expectedVersion: 1, firstName: "Renamed" }),
  },
  {
    name: "POST /organizations/:orgId/contacts/:contactId/archive",
    capability: "contacts.write",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/contacts/${randomUUID()}/archive`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "POST /organizations/:orgId/contacts/:contactId/unarchive",
    capability: "contacts.write",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/contacts/${randomUUID()}/unarchive`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "GET /organizations/:orgId/deals",
    capability: "deals.read.all",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/deals`)
        .set(bearer(user)),
  },
  {
    // Any-of (D-054): MANAGER holds only .all, SALES_REP only .own, and both are admitted.
    name: "POST /organizations/:orgId/deals",
    capability: ["deals.write.all", "deals.write.own"],
    allowed: EVERYONE,
    allowedStatus: 201,
    send: (id, user, seq) =>
      api()
        .post(`${base(id)}/deals`)
        .set(bearer(user))
        .send({ name: `Matrix Deal ${String(seq)}`, value: "10.50" }),
  },
  {
    name: "GET /organizations/:orgId/deals/:dealId",
    capability: "deals.read.all",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .get(`${base(id)}/deals/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "PATCH /organizations/:orgId/deals/:dealId",
    capability: ["deals.write.all", "deals.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .patch(`${base(id)}/deals/${randomUUID()}`)
        .set(bearer(user))
        .send({ expectedVersion: 1, name: "Renamed" }),
  },
  {
    // Admitted callers reach the RPC, which answers NOT_FOUND for an unknown deal (404).
    name: "POST /organizations/:orgId/deals/:dealId/move",
    capability: ["deals.write.all", "deals.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/deals/${randomUUID()}/move`)
        .set(bearer(user))
        .send({ stageId: randomUUID(), expectedVersion: 1 }),
  },
  {
    name: "POST /organizations/:orgId/deals/:dealId/archive",
    capability: ["deals.write.all", "deals.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/deals/${randomUUID()}/archive`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "POST /organizations/:orgId/deals/:dealId/unarchive",
    capability: ["deals.write.all", "deals.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/deals/${randomUUID()}/unarchive`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "GET /organizations/:orgId/tasks",
    capability: "tasks.read.all",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/tasks`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/automations",
    capability: "automations.manage",
    allowed: AUTOMATION_MANAGERS,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/automations`)
        .set(bearer(user)),
  },
  {
    name: "POST /organizations/:orgId/automations",
    capability: "automations.manage",
    allowed: AUTOMATION_MANAGERS,
    allowedStatus: 201,
    send: (id, user, seq) =>
      api()
        .post(`${base(id)}/automations`)
        .set(bearer(user))
        .send({
          name: `Matrix automation ${String(seq)}`,
          conditions: [{ field: "value", operator: "gt", value: "1000" }],
          actions: [{ type: "create_task", title: "Review" }],
        }),
  },
  {
    name: "GET /organizations/:orgId/automations/:ruleId",
    capability: "automations.manage",
    allowed: AUTOMATION_MANAGERS,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .get(`${base(id)}/automations/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "PATCH /organizations/:orgId/automations/:ruleId",
    capability: "automations.manage",
    allowed: AUTOMATION_MANAGERS,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .patch(`${base(id)}/automations/${randomUUID()}`)
        .set(bearer(user))
        .send({ expectedVersion: 1, enabled: false }),
  },
  {
    name: "POST /organizations/:orgId/automations/:ruleId/enable",
    capability: "automations.manage",
    allowed: AUTOMATION_MANAGERS,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/automations/${randomUUID()}/enable`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "POST /organizations/:orgId/automations/:ruleId/disable",
    capability: "automations.manage",
    allowed: AUTOMATION_MANAGERS,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/automations/${randomUUID()}/disable`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "DELETE /organizations/:orgId/automations/:ruleId",
    capability: "automations.manage",
    allowed: AUTOMATION_MANAGERS,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .delete(`${base(id)}/automations/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/imports",
    capability: "imports.read",
    allowed: EVERYONE,
    allowedStatus: 200,
    send: (id, user) =>
      api()
        .get(`${base(id)}/imports`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/imports/:importId",
    capability: "imports.read",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .get(`${base(id)}/imports/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "GET /organizations/:orgId/imports/:importId/reject-report",
    capability: "imports.read",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .get(`${base(id)}/imports/${randomUUID()}/reject-report`)
        .set(bearer(user)),
  },
  {
    // No file: admitted callers reach the handler and get IMPORT_FILE_INVALID (400), so the probe
    // creates no row, no object and no queue job.
    name: "POST /organizations/:orgId/imports",
    capability: "imports.write",
    allowed: EVERYONE,
    allowedStatus: 400,
    send: (id, user) =>
      api()
        .post(`${base(id)}/imports`)
        .set(bearer(user))
        .send({}),
  },
  {
    // Any-of (D-069): MANAGER holds only .all, SALES_REP only .own, and both are admitted.
    name: "POST /organizations/:orgId/tasks",
    capability: ["tasks.write.all", "tasks.write.own"],
    allowed: EVERYONE,
    allowedStatus: 201,
    send: (id, user, seq) =>
      api()
        .post(`${base(id)}/tasks`)
        .set(bearer(user))
        .send({ title: `Matrix Task ${String(seq)}` }),
  },
  {
    name: "GET /organizations/:orgId/tasks/:taskId",
    capability: "tasks.read.all",
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .get(`${base(id)}/tasks/${randomUUID()}`)
        .set(bearer(user)),
  },
  {
    name: "PATCH /organizations/:orgId/tasks/:taskId",
    capability: ["tasks.write.all", "tasks.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .patch(`${base(id)}/tasks/${randomUUID()}`)
        .set(bearer(user))
        .send({ expectedVersion: 1, title: "Renamed" }),
  },
  {
    // Admitted callers reach the RPC, which answers NOT_FOUND for an unknown task (404).
    name: "POST /organizations/:orgId/tasks/:taskId/complete",
    capability: ["tasks.write.all", "tasks.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/tasks/${randomUUID()}/complete`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "POST /organizations/:orgId/tasks/:taskId/reopen",
    capability: ["tasks.write.all", "tasks.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/tasks/${randomUUID()}/reopen`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "POST /organizations/:orgId/tasks/:taskId/archive",
    capability: ["tasks.write.all", "tasks.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/tasks/${randomUUID()}/archive`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
  {
    name: "POST /organizations/:orgId/tasks/:taskId/unarchive",
    capability: ["tasks.write.all", "tasks.write.own"],
    allowed: EVERYONE,
    allowedStatus: 404,
    send: (id, user) =>
      api()
        .post(`${base(id)}/tasks/${randomUUID()}/unarchive`)
        .set(bearer(user))
        .send({ expectedVersion: 1 }),
  },
];

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  const [owner, admin, manager, rep, outsider] = await Promise.all([
    createTestUser({ displayName: "Matrix Owner" }),
    createTestUser({ displayName: "Matrix Admin" }),
    createTestUser({ displayName: "Matrix Manager" }),
    createTestUser({ displayName: "Matrix Rep" }),
    createTestUser({ displayName: "Matrix Outsider" }),
  ]);
  Object.assign(users, {
    OWNER: owner,
    ADMIN: admin,
    MANAGER: manager,
    SALES_REP: rep,
    OUTSIDER: outsider,
  });
  const created = await api()
    .post("/api/v1/organizations")
    .set(bearer(owner))
    .send({ name: "Matrix Org", slug: `mx-${randomUUID().slice(0, 12)}` });
  expect(created.status).toBe(201);
  orgId = organizationSchema.parse(created.body).id;
  await adminAddMember(orgId, admin.id, "ADMIN");
  await adminAddMember(orgId, manager.id, "MANAGER");
  await adminAddMember(orgId, rep.id, "SALES_REP");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("expectation table agrees with the capability map", () => {
  for (const probe of PROBES) {
    it(`${probe.name} (${[probe.capability].flat().join(" | ")})`, () => {
      for (const role of ROLES) {
        const required = [probe.capability].flat();
        expect(probe.allowed[role], role).toBe(
          required.some((capability) => hasCapability(role, capability)),
        );
      }
    });
  }
});

describe("endpoint x role matrix (real Supabase)", () => {
  let seq = 0;
  for (const probe of PROBES) {
    for (const role of ROLES) {
      const allowed = probe.allowed[role];
      it(`${probe.name} as ${role} -> ${allowed ? String(probe.allowedStatus) : "403 FORBIDDEN"}`, async () => {
        seq += 1;
        const res = await probe.send(orgId, users[role], seq);
        expect(res.status).toBe(allowed ? probe.allowedStatus : 403);
        if (!allowed) expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
      });
    }
    it(`${probe.name} as an outsider -> 404 NOT_FOUND`, async () => {
      seq += 1;
      const res = await probe.send(orgId, users.OUTSIDER, seq);
      expect(res.status).toBe(404);
      expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
    });
  }

  it("GET /organizations/:orgId/me returns exactly capabilitiesFor(role)", async () => {
    for (const role of ROLES) {
      const res = await api()
        .get(`${base(orgId)}/me`)
        .set(bearer(users[role]));
      expect(organizationMembershipSchema.parse(res.body)).toEqual({
        organizationId: orgId,
        role,
        capabilities: [...capabilitiesFor(role)],
      });
    }
  });

  it("SALES_REP cannot manage members (acceptance criterion)", async () => {
    const res = await api()
      .patch(`${base(orgId)}/members/${users.MANAGER.id}`)
      .set(bearer(users.SALES_REP))
      .send({ role: "SALES_REP" });
    expect(res.status).toBe(403);
  });
});

describe("deals: own vs all, rep-specific rows (D-054)", () => {
  const dealsUrl = () => `${base(orgId)}/deals`;

  async function createDeal(user: TestUser, body: Record<string, unknown>) {
    const res = await api()
      .post(dealsUrl())
      .set(bearer(user))
      .send({ name: "Own-vs-all", ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return dealSchema.parse(res.body);
  }

  it("a SALES_REP creates a deal for themselves but not for another owner or nobody", async () => {
    const mine = await createDeal(users.SALES_REP, {});
    expect(mine.ownerId).toBe(users.SALES_REP.id);
    for (const ownerId of [users.MANAGER.id, null]) {
      const res = await api()
        .post(dealsUrl())
        .set(bearer(users.SALES_REP))
        .send({ name: "Not mine", ownerId });
      expect(res.status).toBe(403);
      expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
    }
  });

  it("a SALES_REP edits and archives their own deal, never a manager's", async () => {
    const mine = await createDeal(users.SALES_REP, {});
    const theirs = await createDeal(users.MANAGER, {});
    const edit = await api()
      .patch(`${dealsUrl()}/${mine.id}`)
      .set(bearer(users.SALES_REP))
      .send({ expectedVersion: mine.version, name: "Renamed by rep" });
    expect(edit.status).toBe(200);
    for (const [method, path, body] of [
      ["patch", theirs.id, { expectedVersion: theirs.version, name: "Hijack" }],
      ["post", `${theirs.id}/archive`, { expectedVersion: theirs.version }],
    ] as const) {
      const res = await api()
        [method](`${dealsUrl()}/${path}`)
        .set(bearer(users.SALES_REP))
        .send(body);
      expect(res.status, `${method} ${path}`).toBe(403);
    }
    const reread = await api().get(`${dealsUrl()}/${theirs.id}`).set(bearer(users.SALES_REP));
    expect(dealSchema.parse(reread.body)).toMatchObject({ name: "Own-vs-all", version: 1 });
  });

  it("a MANAGER edits a rep's deal", async () => {
    const mine = await createDeal(users.SALES_REP, {});
    const res = await api()
      .patch(`${dealsUrl()}/${mine.id}`)
      .set(bearer(users.MANAGER))
      .send({ expectedVersion: mine.version, ownerId: users.MANAGER.id });
    expect(res.status).toBe(200);
    expect(dealSchema.parse(res.body).ownerId).toBe(users.MANAGER.id);
  });

  it("stage moves: a SALES_REP moves their own deal, never a manager's; a MANAGER moves a rep's", async () => {
    const pipelines = await api()
      .get(`${base(orgId)}/pipelines`)
      .set(bearer(users.OWNER));
    const stages = pipelineSchema.parse((pipelines.body as { items: unknown[] }).items[0]).stages;
    const [lead, qualified] = [stages[0]?.id ?? "", stages[1]?.id ?? ""];
    const mine = await createDeal(users.SALES_REP, {});
    const theirs = await createDeal(users.MANAGER, {});
    const own = await api()
      .post(`${dealsUrl()}/${mine.id}/move`)
      .set(bearer(users.SALES_REP))
      .send({ stageId: qualified, expectedVersion: mine.version });
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(dealSchema.parse(own.body)).toMatchObject({ stageId: qualified, version: 2 });
    const other = await api()
      .post(`${dealsUrl()}/${theirs.id}/move`)
      .set(bearer(users.SALES_REP))
      .send({ stageId: qualified, expectedVersion: theirs.version });
    expect(other.status).toBe(403);
    expect(problemDetailsSchema.parse(other.body).code).toBe("FORBIDDEN");
    const reread = await api().get(`${dealsUrl()}/${theirs.id}`).set(bearer(users.OWNER));
    expect(dealSchema.parse(reread.body)).toMatchObject({ stageId: lead, version: 1 });
    const byManager = await api()
      .post(`${dealsUrl()}/${mine.id}/move`)
      .set(bearer(users.MANAGER))
      .send({ stageId: lead, expectedVersion: 2 });
    expect(byManager.status).toBe(200);
    expect(dealSchema.parse(byManager.body)).toMatchObject({ stageId: lead, version: 3 });
  });
});

describe("tasks: own vs all, rep-specific rows (D-069)", () => {
  const tasksUrl = () => `${base(orgId)}/tasks`;

  async function createTask(user: TestUser, body: Record<string, unknown>) {
    const res = await api()
      .post(tasksUrl())
      .set(bearer(user))
      .send({ title: "Matrix task", ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return taskSchema.parse(res.body);
  }

  it("a SALES_REP creates a task for themselves but not for someone else or nobody", async () => {
    const mine = await createTask(users.SALES_REP, {});
    expect(mine.assignedTo).toBe(users.SALES_REP.id);
    for (const assignedTo of [users.MANAGER.id, null]) {
      const res = await api()
        .post(tasksUrl())
        .set(bearer(users.SALES_REP))
        .send({ title: "Not mine", assignedTo });
      expect(res.status).toBe(403);
      expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
    }
  });

  it("a SALES_REP changes, completes and archives their own task, never a manager's", async () => {
    const mine = await createTask(users.SALES_REP, {});
    const theirs = await createTask(users.MANAGER, {});
    const own = await api()
      .patch(`${tasksUrl()}/${mine.id}`)
      .set(bearer(users.SALES_REP))
      .send({ expectedVersion: 1, title: "Renamed by rep" });
    expect(own.status).toBe(200);
    const completed = await api()
      .post(`${tasksUrl()}/${mine.id}/complete`)
      .set(bearer(users.SALES_REP))
      .send({ expectedVersion: 2 });
    expect(completed.status).toBe(200);
    for (const [method, path, body] of [
      ["patch", theirs.id, { expectedVersion: 1, title: "Hijack" }],
      ["post", `${theirs.id}/complete`, { expectedVersion: 1 }],
      ["post", `${theirs.id}/reopen`, { expectedVersion: 1 }],
      ["post", `${theirs.id}/archive`, { expectedVersion: 1 }],
    ] as const) {
      const res = await api()
        [method](`${tasksUrl()}/${path}`)
        .set(bearer(users.SALES_REP))
        .send(body);
      expect(res.status, path).toBe(403);
      expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
    }
    const reread = await api().get(`${tasksUrl()}/${theirs.id}`).set(bearer(users.SALES_REP));
    expect(taskSchema.parse(reread.body)).toMatchObject({ title: "Matrix task", version: 1 });
  });

  it("a MANAGER changes and completes a rep's task", async () => {
    const mine = await createTask(users.SALES_REP, {});
    const res = await api()
      .patch(`${tasksUrl()}/${mine.id}`)
      .set(bearer(users.MANAGER))
      .send({ expectedVersion: 1, assignedTo: users.MANAGER.id });
    expect(res.status).toBe(200);
    expect(taskSchema.parse(res.body).assignedTo).toBe(users.MANAGER.id);
    const completed = await api()
      .post(`${tasksUrl()}/${mine.id}/complete`)
      .set(bearer(users.MANAGER))
      .send({ expectedVersion: 2 });
    expect(completed.status).toBe(200);
  });
});
