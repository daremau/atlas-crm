import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminAddMember,
  adminCountMembersWithRole,
  cleanupTestUsers,
  createTestUser,
} from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  memberPageSchema,
  memberSchema,
  organizationSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Role } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Runs against local Supabase (real Auth, JWKS, RLS and RPCs). Memberships are seeded with a
// test-only service-role client (D-033) because invitations do not exist yet.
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
const membersUrl = (id = orgId) => `/api/v1/organizations/${id}/members`;

async function createOrg(user: TestUser): Promise<string> {
  const res = await api()
    .post("/api/v1/organizations")
    .set(bearer(user))
    .send({ name: "Members Int", slug: `mem-${randomUUID().slice(0, 12)}` });
  expect(res.status).toBe(201);
  return organizationSchema.parse(res.body).id;
}

function patch(actor: TestUser, target: TestUser, role: Role, id = orgId) {
  return api()
    .patch(`${membersUrl(id)}/${target.id}`)
    .set(bearer(actor))
    .send({ role });
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, admin, manager, rep, outsider] = await Promise.all([
    createTestUser({ displayName: "Zed Owner" }),
    createTestUser({ displayName: "Ann Admin" }),
    createTestUser({ displayName: "Max Manager" }),
    createTestUser({ displayName: "Rae Rep" }),
    createTestUser({ displayName: "Olly Outsider" }),
  ]);
  orgId = await createOrg(owner);
  await adminAddMember(orgId, admin.id, "ADMIN");
  await adminAddMember(orgId, manager.id, "MANAGER");
  await adminAddMember(orgId, rep.id, "SALES_REP");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("members API (real Supabase)", () => {
  it("lists members for every co-member, ordered by name, with profiles", async () => {
    for (const user of [owner, admin, manager, rep]) {
      const res = await api().get(membersUrl()).set(bearer(user));
      expect(res.status).toBe(200);
      const page = memberPageSchema.parse(res.body);
      expect(page.items.map((m) => m.displayName)).toEqual([
        "Ann Admin",
        "Max Manager",
        "Rae Rep",
        "Zed Owner",
      ]);
      expect(page.items.find((m) => m.userId === owner.id)?.role).toBe("OWNER");
      expect(page.nextCursor).toBeNull();
    }
  });

  it("paginates with a (displayName, userId) keyset cursor", async () => {
    const first = await api().get(`${membersUrl()}?limit=3`).set(bearer(owner));
    const page1 = memberPageSchema.parse(first.body);
    expect(page1.items).toHaveLength(3);
    expect(page1.nextCursor).not.toBeNull();
    const second = await api()
      .get(`${membersUrl()}?limit=3&cursor=${page1.nextCursor ?? ""}`)
      .set(bearer(owner));
    const page2 = memberPageSchema.parse(second.body);
    expect(page2.items.map((m) => m.displayName)).toEqual(["Zed Owner"]);
    expect(page2.nextCursor).toBeNull();
  });

  it("gives an outsider 404 on list, PATCH and DELETE (no existence leak)", async () => {
    const unknown = await api().get(membersUrl(randomUUID())).set(bearer(outsider));
    for (const res of [
      await api().get(membersUrl()).set(bearer(outsider)),
      await patch(outsider, rep, "ADMIN"),
      await api().delete(`${membersUrl()}/${rep.id}`).set(bearer(outsider)),
    ]) {
      expect(res.status).toBe(404);
      expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
      expect(problemDetailsSchema.parse(res.body).detail).toBe(
        problemDetailsSchema.parse(unknown.body).detail,
      );
    }
  });

  it("answers 400 for a malformed organization id", async () => {
    const res = await api().get("/api/v1/organizations/nope/members").set(bearer(owner));
    expect(res.status).toBe(400);
  });

  it("forbids a SALES_REP and a MANAGER from changing or removing members (403)", async () => {
    for (const actor of [rep, manager]) {
      const res = await patch(actor, admin, "MANAGER");
      expect(res.status).toBe(403);
      expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
      const del = await api().delete(`${membersUrl()}/${admin.id}`).set(bearer(actor));
      expect(del.status).toBe(403);
    }
  });

  it("lets an ADMIN change a non-owner's role but not grant or touch ownership", async () => {
    const ok = await patch(admin, rep, "MANAGER");
    expect(ok.status).toBe(200);
    expect(memberSchema.parse(ok.body)).toMatchObject({ userId: rep.id, role: "MANAGER" });
    expect((await patch(admin, rep, "SALES_REP")).status).toBe(200);

    const promote = await patch(admin, rep, "OWNER");
    expect(promote.status).toBe(403);
    expect(problemDetailsSchema.parse(promote.body).code).toBe("FORBIDDEN");
    expect((await patch(admin, owner, "ADMIN")).status).toBe(403);
    expect((await api().delete(`${membersUrl()}/${owner.id}`).set(bearer(admin))).status).toBe(403);
  });

  it("rejects invalid bodies with human messages and unknown targets with 404", async () => {
    const bad = await api()
      .patch(`${membersUrl()}/${rep.id}`)
      .set(bearer(owner))
      .send({ role: "GOD" });
    expect(bad.status).toBe(400);
    expect(problemDetailsSchema.parse(bad.body).errors?.[0]?.message).toBe(
      "Choose a role: Owner, Admin, Manager or Sales rep",
    );
    const missing = await api()
      .patch(`${membersUrl()}/${randomUUID()}`)
      .set(bearer(owner))
      .send({ role: "ADMIN" });
    expect(missing.status).toBe(404);
  });

  it("protects the last owner: demoting or removing them is 409 LAST_OWNER", async () => {
    const demote = await patch(owner, owner, "ADMIN");
    expect(demote.status).toBe(409);
    expect(problemDetailsSchema.parse(demote.body).code).toBe("LAST_OWNER");
    const remove = await api().delete(`${membersUrl()}/${owner.id}`).set(bearer(owner));
    expect(remove.status).toBe(409);
    expect(problemDetailsSchema.parse(remove.body).code).toBe("LAST_OWNER");
    expect(await adminCountMembersWithRole(orgId, "OWNER")).toBe(1);
  });

  it("allows an owner to demote themselves once another owner exists", async () => {
    const id = await createOrg(owner);
    await adminAddMember(id, admin.id, "ADMIN");
    expect((await patch(owner, admin, "OWNER", id)).status).toBe(200);
    expect((await patch(owner, owner, "ADMIN", id)).status).toBe(200);
    expect(await adminCountMembersWithRole(id, "OWNER")).toBe(1);
  });

  it("removes a member: 204, and they lose access to the organization", async () => {
    const id = await createOrg(owner);
    await adminAddMember(id, rep.id, "SALES_REP");
    expect((await api().get(`/api/v1/organizations/${id}`).set(bearer(rep))).status).toBe(200);

    const del = await api()
      .delete(`${membersUrl(id)}/${rep.id}`)
      .set(bearer(owner));
    expect(del.status).toBe(204);

    const after = await api().get(`/api/v1/organizations/${id}`).set(bearer(rep));
    expect(after.status).toBe(404);
    const list = await api().get(membersUrl(id)).set(bearer(rep));
    expect(list.status).toBe(404);
    const second = await api()
      .delete(`${membersUrl(id)}/${rep.id}`)
      .set(bearer(owner));
    expect(second.status).toBe(404);
  });

  it("serializes concurrent owner demotions: never zero owners (5 rounds)", async () => {
    for (let round = 0; round < 5; round++) {
      const id = await createOrg(owner);
      await adminAddMember(id, admin.id, "OWNER");
      // Each owner demotes the other at the same time.
      const [a, b] = await Promise.all([
        patch(owner, admin, "ADMIN", id),
        patch(admin, owner, "ADMIN", id),
      ]);
      const statuses = [a.status, b.status].sort();
      // Exactly one wins. The loser is refused: either as the owner who just lost ownership
      // (403 FORBIDDEN, re-checked under the lock) or as the would-be last owner (409 LAST_OWNER).
      expect(statuses[0]).toBe(200);
      const loser = a.status === 200 ? b : a;
      expect([403, 409]).toContain(loser.status);
      expect(["FORBIDDEN", "LAST_OWNER"]).toContain(problemDetailsSchema.parse(loser.body).code);
      expect(await adminCountMembersWithRole(id, "OWNER")).toBe(1);
    }
  });

  it("serializes concurrent self-demotions: exactly one 200 and one 409 LAST_OWNER (5 rounds)", async () => {
    for (let round = 0; round < 5; round++) {
      const id = await createOrg(owner);
      await adminAddMember(id, admin.id, "OWNER");
      const [a, b] = await Promise.all([
        patch(owner, owner, "ADMIN", id),
        patch(admin, admin, "ADMIN", id),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const loser = a.status === 409 ? a : b;
      expect(problemDetailsSchema.parse(loser.body).code).toBe("LAST_OWNER");
      expect(await adminCountMembersWithRole(id, "OWNER")).toBe(1);
    }
  });
});
