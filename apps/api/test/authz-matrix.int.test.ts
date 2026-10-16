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
  hasCapability,
  organizationMembershipSchema,
  organizationSchema,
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
  capability: Capability;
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
    it(`${probe.name} (${probe.capability})`, () => {
      for (const role of ROLES) {
        expect(probe.allowed[role], role).toBe(hasCapability(role, probe.capability));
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
