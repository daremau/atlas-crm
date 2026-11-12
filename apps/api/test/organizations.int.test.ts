import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupTestUsers, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  organizationMembershipSchema,
  organizationPageSchema,
  organizationSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { httpServer } from "./support/test-app.js";

// Runs against local Supabase (real Auth, real JWKS, real RLS and the real RPC).
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let alice: TestUser;
let bob: TestUser;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const uniqueSlug = (prefix = "int") => `${prefix}-${randomUUID().slice(0, 12)}`;

async function createOrg(user: TestUser, name: string, slug = uniqueSlug()) {
  const res = await api().post("/api/v1/organizations").set(bearer(user)).send({ name, slug });
  return { res, slug };
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  alice = await createTestUser({ displayName: "Alice Orgs" });
  bob = await createTestUser({ displayName: "Bob Orgs" });
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("organizations API (real Supabase)", () => {
  it("creates an organization: 201 with role OWNER, visible in the creator's list", async () => {
    const { res, slug } = await createOrg(alice, "  Acme Int  ");
    expect(res.status).toBe(201);
    const org = organizationSchema.parse(res.body);
    expect(org).toMatchObject({ name: "Acme Int", slug, role: "OWNER" });

    const list = await api().get("/api/v1/organizations?limit=100").set(bearer(alice));
    expect(list.status).toBe(200);
    expect(organizationPageSchema.parse(list.body).items.map((o) => o.id)).toContain(org.id);

    const one = await api().get(`/api/v1/organizations/${org.id}`).set(bearer(alice));
    expect(one.status).toBe(200);
    expect(organizationSchema.parse(one.body)).toEqual(org);
  });

  it("reports the caller's role and capabilities, and hides them from outsiders", async () => {
    const { res } = await createOrg(alice, "Alice Membership");
    const org = organizationSchema.parse(res.body);

    const mine = await api().get(`/api/v1/organizations/${org.id}/me`).set(bearer(alice));
    expect(mine.status).toBe(200);
    const membership = organizationMembershipSchema.parse(mine.body);
    expect(membership).toMatchObject({ organizationId: org.id, role: "OWNER" });
    expect(membership.capabilities).toContain("organization.read");
    expect(membership.capabilities.length).toBeGreaterThan(1);

    const outsider = await api().get(`/api/v1/organizations/${org.id}/me`).set(bearer(bob));
    expect(outsider.status).toBe(404);
    expect(problemDetailsSchema.parse(outsider.body).code).toBe("NOT_FOUND");
  });

  it("isolates tenants: Bob neither lists nor reads Alice's organization (404, not 403)", async () => {
    const { res } = await createOrg(alice, "Alice Private");
    const org = organizationSchema.parse(res.body);

    const bobList = await api().get("/api/v1/organizations?limit=100").set(bearer(bob));
    expect(bobList.status).toBe(200);
    expect(organizationPageSchema.parse(bobList.body).items.map((o) => o.id)).not.toContain(org.id);

    const bobGet = await api().get(`/api/v1/organizations/${org.id}`).set(bearer(bob));
    expect(bobGet.status).toBe(404);
    expect(problemDetailsSchema.parse(bobGet.body).code).toBe("NOT_FOUND");

    // Identical to an organization that does not exist at all.
    const unknown = await api().get(`/api/v1/organizations/${randomUUID()}`).set(bearer(bob));
    expect(unknown.status).toBe(404);
    expect(problemDetailsSchema.parse(unknown.body).detail).toBe(
      problemDetailsSchema.parse(bobGet.body).detail,
    );
  });

  it("rejects a taken slug with 409 ORGANIZATION_SLUG_TAKEN, even case-insensitively", async () => {
    const { slug } = await createOrg(alice, "First");
    const dup = await createOrg(bob, "Second", slug.toUpperCase());
    expect(dup.res.status).toBe(409);
    expect(problemDetailsSchema.parse(dup.res.body).code).toBe("ORGANIZATION_SLUG_TAKEN");
  });

  it("keeps a failed create from leaving partial state", async () => {
    const { slug } = await createOrg(alice, "Once");
    const before = await api().get("/api/v1/organizations?limit=100").set(bearer(bob));
    const dup = await createOrg(bob, "Twice", slug);
    expect(dup.res.status).toBe(409);
    const after = await api().get("/api/v1/organizations?limit=100").set(bearer(bob));
    expect(organizationPageSchema.parse(after.body).items).toEqual(
      organizationPageSchema.parse(before.body).items,
    );
  });

  it("paginates with a keyset cursor", async () => {
    const carol = await createTestUser({ displayName: "Carol Paging" });
    const created: string[] = [];
    // Names with punctuation exercise the cursor filter quoting.
    for (const name of ['Pg "A", (one)', "Pg B", "Pg B"]) {
      const { res } = await createOrg(carol, name);
      expect(res.status).toBe(201);
      created.push(organizationSchema.parse(res.body).id);
    }

    const first = await api().get("/api/v1/organizations?limit=2").set(bearer(carol));
    const page1 = organizationPageSchema.parse(first.body);
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();

    const second = await api()
      .get(`/api/v1/organizations?limit=2&cursor=${page1.nextCursor ?? ""}`)
      .set(bearer(carol));
    const page2 = organizationPageSchema.parse(second.body);
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();

    const seen = [...page1.items, ...page2.items].map((o) => o.id);
    expect(new Set(seen)).toEqual(new Set(created));
  });

  it("rejects direct writes that bypass the RPC (no insert grants)", async () => {
    // Defence in depth check through the API's own client path is not possible, so use PostgREST.
    const res = await fetch(`${config.supabase.url}/rest/v1/organization_members`, {
      method: "POST",
      headers: {
        apikey: config.supabase.publishableKey,
        Authorization: `Bearer ${bob.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ organization_id: randomUUID(), user_id: bob.id, role: "OWNER" }),
    });
    expect(res.status).toBe(403);
  });
});
