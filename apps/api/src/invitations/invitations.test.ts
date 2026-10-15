import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  acceptInvitationResponseSchema,
  createInvitationResponseSchema,
  invitationPageSchema,
  invitationPreviewSchema,
  problemDetailsSchema,
} from "@atlas/contracts";
import type { ErrorCode } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken, TEST_USER_ID } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeCreatedAtIdCursor } from "../common/pagination/cursor.js";
import type { InvitationRecord } from "./invitations.repository.js";
import { hashInvitationToken } from "./token.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const INVITATION_ID = "22222222-2222-4222-8222-222222222222";
const TOKEN = "A".repeat(43);

function record(n: number, overrides: Partial<InvitationRecord> = {}): InvitationRecord {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    email: `invitee${String(n)}@example.com`,
    role: "MANAGER",
    invitedBy: { userId: TEST_USER_ID, displayName: "Test User" },
    expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    createdAt: "2026-10-15T12:00:00.123Z",
    createdAtRaw: "2026-10-15T12:00:00.123456+00:00",
    ...overrides,
  };
}

let t: TestApp;
let token: string;
beforeAll(async () => {
  t = await createTestApp();
  token = await mintToken(t.keys.privateKey);
});
afterAll(async () => {
  await t.app.close();
});
beforeEach(() => {
  t.logs.clear();
  t.membership.findRole.mockReset().mockResolvedValue("OWNER");
  t.invitations.create.mockReset().mockResolvedValue(record(1));
  t.invitations.listPending.mockReset().mockResolvedValue([]);
  t.invitations.revoke.mockReset().mockResolvedValue();
  t.invitations.preview.mockReset().mockResolvedValue(null);
  t.invitations.accept.mockReset().mockRejectedValue(new Error("not stubbed"));
});

const auth = () => ({ Authorization: `Bearer ${token}` });
const api = () => request(httpServer(t.app));
const base = (orgId = ORG_ID) => `/api/v1/organizations/${orgId}/invitations`;

describe("organization guards on every invitation route", () => {
  const send = (method: "post" | "get" | "delete", url: string) => {
    const req = api()[method](url).set(auth());
    return method === "post" ? req.send({ email: "a@example.com", role: "MANAGER" }) : req;
  };
  const ROUTES = [
    ["post", base()],
    ["get", base()],
    ["delete", `${base()}/${INVITATION_ID}`],
  ] as const;

  it.each(ROUTES)("%s: a non-member gets 404 NOT_FOUND", async (method, url) => {
    t.membership.findRole.mockResolvedValue(null);
    const res = await send(method, url);
    expect(res.status).toBe(404);
    expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
    expect(t.invitations.create).not.toHaveBeenCalled();
    expect(t.invitations.listPending).not.toHaveBeenCalled();
    expect(t.invitations.revoke).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("%s: a MANAGER gets 403 FORBIDDEN", async (method, url) => {
    t.membership.findRole.mockResolvedValue("MANAGER");
    const res = await send(method, url);
    expect(res.status).toBe(403);
    expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
    expect(t.invitations.create).not.toHaveBeenCalled();
    expect(t.invitations.listPending).not.toHaveBeenCalled();
    expect(t.invitations.revoke).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("%s: requires authentication", async (method, url) => {
    expect((await api()[method](url)).status).toBe(401);
  });

  it("answers 400 for a malformed organization id or invitation id", async () => {
    expect((await api().get(base("nope")).set(auth())).status).toBe(400);
    expect((await api().delete(`${base()}/nope`).set(auth())).status).toBe(400);
  });
});

describe("POST /organizations/:orgId/invitations", () => {
  it("creates an invitation and returns the accept link exactly once", async () => {
    const res = await api()
      .post(base())
      .set(auth())
      .send({ email: "  New.Person@Example.COM ", role: "MANAGER" });
    expect(res.status).toBe(201);
    const body = createInvitationResponseSchema.parse(res.body);
    const url = new URL(body.acceptUrl);
    expect(url.origin).toBe("http://localhost:3000");
    expect(url.pathname).toBe("/invite");
    const issued = url.searchParams.get("token") ?? "";
    expect(issued).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // The API normalised the email, and stored only the hash of the issued token.
    const args = t.invitations.create.mock.calls[0]?.slice(1);
    expect(args?.slice(0, 3)).toEqual([ORG_ID, "new.person@example.com", "MANAGER"]);
    expect(args?.[3]).toBe(hashInvitationToken(issued));
  });

  it("never exposes a token hash in the response", async () => {
    const res = await api()
      .post(base())
      .set(auth())
      .send({ email: "a@example.com", role: "MANAGER" });
    const raw = JSON.stringify(res.body);
    expect(raw.toLowerCase()).not.toContain("tokenhash");
    expect(raw).not.toContain("token_hash");
    const issued = new URL(
      createInvitationResponseSchema.parse(res.body).acceptUrl,
    ).searchParams.get("token");
    expect(raw).not.toContain(hashInvitationToken(issued ?? ""));
  });

  it("logs the operation without the token, its hash or the email address", async () => {
    const res = await api()
      .post(base())
      .set(auth())
      .send({ email: "secret.person@example.com", role: "ADMIN" });
    const issued =
      new URL(createInvitationResponseSchema.parse(res.body).acceptUrl).searchParams.get("token") ??
      "";
    const logs = t.logs.text();
    expect(logs).not.toContain(issued);
    expect(logs).not.toContain(hashInvitationToken(issued));
    expect(logs).not.toContain("secret.person");
    const line = t.logs.lines().find((l) => l["operation"] === "invitation.create");
    expect(line).toMatchObject({
      organizationId: ORG_ID,
      userId: TEST_USER_ID,
      invitationId: record(1).id,
      role: "MANAGER",
      emailDomain: "example.com",
      level: 30,
    });
  });

  it.each([
    ["a bad email", { email: "nope", role: "MANAGER" }, "email"],
    ["a missing email", { role: "MANAGER" }, "email"],
    ["a bad role", { email: "a@example.com", role: "GOD" }, "role"],
    ["extra fields", { email: "a@example.com", role: "MANAGER", invitedBy: TEST_USER_ID }, ""],
  ])("rejects %s with 400 VALIDATION_FAILED", async (_label, body, path) => {
    const res = await api().post(base()).set(auth()).send(body);
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe("VALIDATION_FAILED");
    expect(problem.errors?.[0]?.path).toBe(path);
    expect(t.invitations.create).not.toHaveBeenCalled();
  });
});

describe("GET /organizations/:orgId/invitations", () => {
  it("lists pending invitations and flags expired ones", async () => {
    t.invitations.listPending.mockResolvedValue([
      record(1),
      record(2, { expiresAt: new Date(Date.now() - 1000).toISOString() }),
    ]);
    const res = await api().get(base()).set(auth());
    expect(res.status).toBe(200);
    const page = invitationPageSchema.parse(res.body);
    expect(page.items.map((i) => i.status)).toEqual(["pending", "expired"]);
    expect(page.nextCursor).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain("createdAtRaw");
    expect(t.invitations.listPending.mock.calls[0]?.[2]).toBe(26);
  });

  it("emits a full-precision (createdAt, id) cursor and reads it back", async () => {
    t.invitations.listPending.mockResolvedValue([record(3), record(2), record(1)]);
    const first = await api().get(`${base()}?limit=2`).set(auth());
    const page = invitationPageSchema.parse(first.body);
    expect(page.items).toHaveLength(2);
    expect(decodeCreatedAtIdCursor(page.nextCursor ?? "")).toEqual({
      createdAt: "2026-10-15T12:00:00.123456+00:00",
      id: record(2).id,
    });
    await api()
      .get(`${base()}?limit=2&cursor=${page.nextCursor ?? ""}`)
      .set(auth());
    expect(t.invitations.listPending.mock.calls[1]?.[3]).toEqual({
      createdAt: "2026-10-15T12:00:00.123456+00:00",
      id: record(2).id,
    });
  });

  it.each(["limit=0", "limit=101", "cursor=%25%25"])("rejects %s", async (qs) => {
    const res = await api().get(`${base()}?${qs}`).set(auth());
    expect(res.status).toBe(400);
  });
});

describe("DELETE /organizations/:orgId/invitations/:invitationId", () => {
  it("revokes and answers 204", async () => {
    const res = await api().delete(`${base()}/${INVITATION_ID}`).set(auth());
    expect(res.status).toBe(204);
    expect(t.invitations.revoke.mock.calls[0]?.slice(1)).toEqual([ORG_ID, INVITATION_ID]);
    expect(t.logs.lines().find((l) => l["operation"] === "invitation.revoke")).toMatchObject({
      invitationId: INVITATION_ID,
    });
  });
});

describe("POST /invitations/preview and /invitations/accept", () => {
  it("previews by hash and never reveals the email", async () => {
    t.invitations.preview.mockResolvedValue({
      organizationName: "Acme",
      role: "MANAGER",
      inviterName: "Ann",
      expiresAt: "2026-10-22T12:00:00.000Z",
      status: "pending",
    });
    const res = await api().post("/api/v1/invitations/preview").set(auth()).send({ token: TOKEN });
    expect(res.status).toBe(200);
    expect(invitationPreviewSchema.parse(res.body).organizationName).toBe("Acme");
    expect(t.invitations.preview.mock.calls[0]?.[1]).toBe(hashInvitationToken(TOKEN));
    expect(JSON.stringify(res.body)).not.toContain("@");
  });

  it("answers 404 INVITATION_NOT_FOUND for an unknown token, with a fixed detail", async () => {
    const res = await api().post("/api/v1/invitations/preview").set(auth()).send({ token: TOKEN });
    expect(res.status).toBe(404);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe("INVITATION_NOT_FOUND");
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  });

  it("accepts and logs without the token or its hash", async () => {
    t.invitations.accept.mockResolvedValue({ organizationId: ORG_ID, role: "MANAGER" });
    const res = await api().post("/api/v1/invitations/accept").set(auth()).send({ token: TOKEN });
    expect(res.status).toBe(200);
    expect(acceptInvitationResponseSchema.parse(res.body)).toEqual({
      organizationId: ORG_ID,
      role: "MANAGER",
    });
    expect(t.logs.lines().find((l) => l["operation"] === "invitation.accept")).toMatchObject({
      organizationId: ORG_ID,
      userId: TEST_USER_ID,
      invitationRole: "MANAGER",
    });
    expect(t.logs.text()).not.toContain(TOKEN);
    expect(t.logs.text()).not.toContain(hashInvitationToken(TOKEN));
  });

  it.each([
    ["too short", { token: "abc" }],
    ["bad alphabet", { token: `${"A".repeat(42)}!` }],
    ["missing", {}],
    ["extra field", { token: TOKEN, email: "a@example.com" }],
  ])("rejects a %s token body with 400 and does not echo it", async (_label, body) => {
    for (const path of ["preview", "accept"]) {
      const res = await api().post(`/api/v1/invitations/${path}`).set(auth()).send(body);
      expect(res.status).toBe(400);
      expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
      expect(JSON.stringify(res.body)).not.toContain(`${"A".repeat(42)}!`);
    }
    expect(t.invitations.preview).not.toHaveBeenCalled();
    expect(t.invitations.accept).not.toHaveBeenCalled();
  });

  it("requires authentication", async () => {
    expect((await api().post("/api/v1/invitations/preview").send({ token: TOKEN })).status).toBe(
      401,
    );
    expect((await api().post("/api/v1/invitations/accept").send({ token: TOKEN })).status).toBe(
      401,
    );
  });
});

describe("error mapping", () => {
  const CODES: ErrorCode[] = [
    "INVITATION_NOT_FOUND",
    "INVITATION_EXPIRED",
    "INVITATION_ALREADY_USED",
    "INVITATION_EMAIL_MISMATCH",
    "INVITATION_ALREADY_PENDING",
    "INVITATION_LIMIT_REACHED",
    "ALREADY_MEMBER",
  ];

  it.each(CODES)("%s maps to its registry status", async (code) => {
    t.invitations.accept.mockRejectedValue(new DomainError(code));
    t.invitations.create.mockRejectedValue(new DomainError(code));
    for (const res of [
      await api().post("/api/v1/invitations/accept").set(auth()).send({ token: TOKEN }),
      await api().post(base()).set(auth()).send({ email: "a@example.com", role: "MANAGER" }),
    ]) {
      expect(res.status).toBe(ERROR_CODES[code].status);
      expect(res.headers["content-type"]).toContain("application/problem+json");
      expect(problemDetailsSchema.parse(res.body).code).toBe(code);
    }
  });

  it("uses the statuses the plan names", () => {
    expect(ERROR_CODES.INVITATION_NOT_FOUND.status).toBe(404);
    expect(ERROR_CODES.INVITATION_EXPIRED.status).toBe(410);
    expect(ERROR_CODES.INVITATION_ALREADY_USED.status).toBe(409);
    expect(ERROR_CODES.INVITATION_EMAIL_MISMATCH.status).toBe(403);
    expect(ERROR_CODES.INVITATION_ALREADY_PENDING.status).toBe(409);
    expect(ERROR_CODES.INVITATION_LIMIT_REACHED.status).toBe(409);
    expect(ERROR_CODES.ALREADY_MEMBER.status).toBe(409);
  });
});
