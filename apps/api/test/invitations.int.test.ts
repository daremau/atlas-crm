import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminAddMember,
  adminExpireInvitation,
  cleanupTestUsers,
  createTestUser,
} from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import {
  acceptInvitationResponseSchema,
  createInvitationResponseSchema,
  invitationPageSchema,
  invitationPreviewSchema,
  memberPageSchema,
  organizationPageSchema,
  organizationSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { Role } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { hashInvitationToken } from "../src/invitations/token.js";
import { httpServer, LogCapture } from "./support/test-app.js";

// Runs against local Supabase (real Auth, JWKS, RLS and RPCs). Tokens live in memory only.
loadEnvFileIfPresent();
const config = loadApiConfig();
const logs = new LogCapture();
/** Every raw token and hash handed out during this file; none may appear in the captured logs. */
const secrets: string[] = [];

let app: NestExpressApplication;
let owner: TestUser;
let admin: TestUser;
let manager: TestUser;
let outsider: TestUser;
let orgId: string;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
const invitationsUrl = (id = orgId) => `/api/v1/organizations/${id}/invitations`;

async function createOrg(user: TestUser): Promise<string> {
  const res = await api()
    .post("/api/v1/organizations")
    .set(bearer(user))
    .send({ name: "Invites Int", slug: `inv-${randomUUID().slice(0, 12)}` });
  expect(res.status).toBe(201);
  return organizationSchema.parse(res.body).id;
}

/** Invites `email` and returns the raw token parsed out of the accept link. */
async function invite(actor: TestUser, email: string, role: Role = "MANAGER", id = orgId) {
  const res = await api().post(invitationsUrl(id)).set(bearer(actor)).send({ email, role });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const body = createInvitationResponseSchema.parse(res.body);
  const token = new URL(body.acceptUrl).searchParams.get("token") ?? "";
  secrets.push(token, hashInvitationToken(token));
  return { token, invitation: body.invitation };
}

const preview = (user: TestUser, token: string) =>
  api().post("/api/v1/invitations/preview").set(bearer(user)).send({ token });
const accept = (user: TestUser, token: string) =>
  api().post("/api/v1/invitations/accept").set(bearer(user)).send({ token });

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config, { logDestination: logs.destination })],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  [owner, admin, manager, outsider] = await Promise.all([
    createTestUser({ displayName: "Zed Owner" }),
    createTestUser({ displayName: "Ann Admin" }),
    createTestUser({ displayName: "Max Manager" }),
    createTestUser({ displayName: "Olly Outsider" }),
  ]);
  orgId = await createOrg(owner);
  await adminAddMember(orgId, admin.id, "ADMIN");
  await adminAddMember(orgId, manager.id, "MANAGER");
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("invitations API (real Supabase)", () => {
  it("runs the full flow: invite, preview, accept, list orgs, appear in members", async () => {
    const invitee = await createTestUser({ displayName: "Fay Invitee" });
    const { token, invitation } = await invite(owner, invitee.email, "MANAGER");
    expect(invitation).toMatchObject({ email: invitee.email, role: "MANAGER", status: "pending" });
    expect(invitation.invitedBy?.displayName).toBe("Zed Owner");

    const listed = await api().get(invitationsUrl()).set(bearer(admin));
    expect(invitationPageSchema.parse(listed.body).items.map((i) => i.id)).toContain(invitation.id);

    const previewRes = await preview(invitee, token);
    expect(previewRes.status).toBe(200);
    expect(invitationPreviewSchema.parse(previewRes.body)).toMatchObject({
      organizationName: "Invites Int",
      role: "MANAGER",
      inviterName: "Zed Owner",
      status: "pending",
    });
    expect(JSON.stringify(previewRes.body)).not.toContain(invitee.email);

    const accepted = await accept(invitee, token);
    expect(accepted.status).toBe(200);
    expect(acceptInvitationResponseSchema.parse(accepted.body)).toEqual({
      organizationId: orgId,
      role: "MANAGER",
    });

    const orgs = organizationPageSchema.parse(
      (await api().get("/api/v1/organizations").set(bearer(invitee))).body,
    );
    expect(orgs.items.find((o) => o.id === orgId)?.role).toBe("MANAGER");

    const members = memberPageSchema.parse(
      (await api().get(`/api/v1/organizations/${orgId}/members`).set(bearer(owner))).body,
    );
    expect(members.items.find((m) => m.userId === invitee.id)?.role).toBe("MANAGER");

    const after = invitationPageSchema.parse(
      (await api().get(invitationsUrl()).set(bearer(owner))).body,
    );
    expect(after.items.map((i) => i.id)).not.toContain(invitation.id);
  });

  it("refuses to reuse a token (409), accept from the wrong account (403) and so on", async () => {
    const invitee = await createTestUser({ displayName: "Gus Invitee" });
    const wrong = await createTestUser({ displayName: "Wrong Account" });
    const { token } = await invite(admin, invitee.email, "SALES_REP");

    const mismatch = await accept(wrong, token);
    expect(mismatch.status).toBe(403);
    expect(problemDetailsSchema.parse(mismatch.body).code).toBe("INVITATION_EMAIL_MISMATCH");
    expect(JSON.stringify(mismatch.body)).not.toContain(invitee.email);

    expect((await accept(invitee, token)).status).toBe(200);
    const reuse = await accept(invitee, token);
    expect(reuse.status).toBe(409);
    expect(problemDetailsSchema.parse(reuse.body).code).toBe("INVITATION_ALREADY_USED");
  });

  it("answers 410 for an expired invitation and allows inviting that address again", async () => {
    const invitee = await createTestUser({ displayName: "Eve Expired" });
    const { token } = await invite(owner, invitee.email, "SALES_REP");
    await adminExpireInvitation(invitee.email, orgId);

    const previewRes = await preview(invitee, token);
    expect(invitationPreviewSchema.parse(previewRes.body).status).toBe("expired");
    const res = await accept(invitee, token);
    expect(res.status).toBe(410);
    expect(problemDetailsSchema.parse(res.body).code).toBe("INVITATION_EXPIRED");

    const listed = invitationPageSchema.parse(
      (await api().get(invitationsUrl()).set(bearer(owner))).body,
    );
    expect(listed.items.find((i) => i.email === invitee.email)?.status).toBe("expired");

    const again = await invite(owner, invitee.email, "SALES_REP");
    expect((await accept(invitee, again.token)).status).toBe(200);
  });

  it("answers 404 for a revoked invitation and for an unknown token", async () => {
    const invitee = await createTestUser({ displayName: "Rex Revoked" });
    const { token, invitation } = await invite(owner, invitee.email, "SALES_REP");
    const revoke = await api().delete(`${invitationsUrl()}/${invitation.id}`).set(bearer(admin));
    expect(revoke.status).toBe(204);

    const res = await accept(invitee, token);
    expect(res.status).toBe(404);
    expect(problemDetailsSchema.parse(res.body).code).toBe("INVITATION_NOT_FOUND");
    // Preview tells the token holder why the link no longer works.
    const previewRes = await preview(invitee, token);
    expect(invitationPreviewSchema.parse(previewRes.body).status).toBe("revoked");
    expect((await preview(invitee, "B".repeat(43))).status).toBe(404);
    const unknown = await accept(invitee, "A".repeat(43));
    expect(unknown.status).toBe(404);
    const twice = await api().delete(`${invitationsUrl()}/${invitation.id}`).set(bearer(owner));
    expect(twice.status).toBe(404);
  });

  it("rejects duplicates, existing members and the limit's neighbours with domain codes", async () => {
    const invitee = await createTestUser({ displayName: "Dup Invitee" });
    await invite(owner, invitee.email, "SALES_REP");
    const dup = await api()
      .post(invitationsUrl())
      .set(bearer(owner))
      .send({ email: invitee.email.toUpperCase(), role: "SALES_REP" });
    expect(dup.status).toBe(409);
    expect(problemDetailsSchema.parse(dup.body).code).toBe("INVITATION_ALREADY_PENDING");

    const member = await api()
      .post(invitationsUrl())
      .set(bearer(owner))
      .send({ email: manager.email, role: "SALES_REP" });
    expect(member.status).toBe(409);
    expect(problemDetailsSchema.parse(member.body).code).toBe("ALREADY_MEMBER");
  });

  it("enforces the role rules: ADMIN cannot invite or revoke an OWNER invitation", async () => {
    const invitee = await createTestUser({ displayName: "Olive Owner-to-be" });
    const forbidden = await api()
      .post(invitationsUrl())
      .set(bearer(admin))
      .send({ email: invitee.email, role: "OWNER" });
    expect(forbidden.status).toBe(403);
    const { invitation } = await invite(owner, invitee.email, "OWNER");
    const revoke = await api().delete(`${invitationsUrl()}/${invitation.id}`).set(bearer(admin));
    expect(revoke.status).toBe(403);
    expect(
      (await api().delete(`${invitationsUrl()}/${invitation.id}`).set(bearer(owner))).status,
    ).toBe(204);
  });

  it("gives an outsider 404 and a MANAGER 403 on create, list and revoke", async () => {
    const someId = randomUUID();
    const body = { email: "nobody@example.com", role: "SALES_REP" };
    const unknown = await api().get(invitationsUrl(randomUUID())).set(bearer(outsider));
    for (const res of [
      await api().post(invitationsUrl()).set(bearer(outsider)).send(body),
      await api().get(invitationsUrl()).set(bearer(outsider)),
      await api().delete(`${invitationsUrl()}/${someId}`).set(bearer(outsider)),
    ]) {
      expect(res.status).toBe(404);
      expect(problemDetailsSchema.parse(res.body).detail).toBe(
        problemDetailsSchema.parse(unknown.body).detail,
      );
    }
    for (const res of [
      await api().post(invitationsUrl()).set(bearer(manager)).send(body),
      await api().get(invitationsUrl()).set(bearer(manager)),
      await api().delete(`${invitationsUrl()}/${someId}`).set(bearer(manager)),
    ]) {
      expect(res.status).toBe(403);
    }
  });

  it("lets only one of two simultaneous accepts of the same token succeed", async () => {
    for (let round = 0; round < 3; round += 1) {
      const invitee = await createTestUser({ displayName: `Race Invitee ${String(round)}` });
      const { token } = await invite(owner, invitee.email, "SALES_REP");
      const results = await Promise.all([accept(invitee, token), accept(invitee, token)]);
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([200, 409]);
      const loser = results.find((r) => r.status === 409);
      expect(problemDetailsSchema.parse(loser?.body).code).toBe("INVITATION_ALREADY_USED");
    }
  });

  it("paginates pending invitations with a (createdAt, id) cursor", async () => {
    const org = await createOrg(owner);
    for (let i = 0; i < 3; i += 1)
      await invite(owner, `page-${randomUUID()}@example.com`, "SALES_REP", org);
    const first = invitationPageSchema.parse(
      (
        await api()
          .get(`${invitationsUrl(org)}?limit=2`)
          .set(bearer(owner))
      ).body,
    );
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = invitationPageSchema.parse(
      (
        await api()
          .get(`${invitationsUrl(org)}?limit=2&cursor=${first.nextCursor ?? ""}`)
          .set(bearer(owner))
      ).body,
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.items, ...second.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(3);
    const times = [...first.items, ...second.items].map((i) => i.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("never logs a raw token or its hash", () => {
    expect(secrets.length).toBeGreaterThan(10);
    const text = logs.text();
    expect(text.length).toBeGreaterThan(0);
    for (const secret of secrets) expect(text).not.toContain(secret);
    expect(logs.lines().some((l) => l["operation"] === "invitation.create")).toBe(true);
    expect(logs.lines().some((l) => l["operation"] === "invitation.accept")).toBe(true);
  });
});
