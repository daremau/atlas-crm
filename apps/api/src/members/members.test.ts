import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { memberPageSchema, memberSchema, problemDetailsSchema } from "@atlas/contracts";
import type { Member, Role } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken, TEST_USER_ID } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeNameIdCursor } from "../common/pagination/cursor.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const TARGET_ID = "11111111-1111-4111-8111-111111111111";

function member(n: number, role: Role = "SALES_REP"): Member {
  return {
    userId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    displayName: `Member ${String(n).padStart(2, "0")}`,
    avatarUrl: null,
    role,
    joinedAt: "2026-10-14T12:00:00.000Z",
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
  t.members.list.mockReset().mockResolvedValue([]);
  t.members.find.mockReset().mockResolvedValue(null);
  t.members.changeRole.mockReset().mockResolvedValue();
  t.members.remove.mockReset().mockResolvedValue();
});

const auth = () => ({ Authorization: `Bearer ${token}` });
const api = () => request(httpServer(t.app));
const base = (orgId = ORG_ID) => `/api/v1/organizations/${orgId}/members`;

const ROUTES = [
  ["GET", base(), undefined],
  ["PATCH", `${base()}/${TARGET_ID}`, { role: "ADMIN" }],
  ["DELETE", `${base()}/${TARGET_ID}`, undefined],
] as const;

describe("organization guards on every members route", () => {
  it.each(ROUTES)("%s: a non-member gets 404 NOT_FOUND", async (method, url, body) => {
    t.membership.findRole.mockResolvedValue(null);
    const res = await api()
      [method === "GET" ? "get" : method === "PATCH" ? "patch" : "delete"](url)
      .set(auth())
      .send(body);
    expect(res.status).toBe(404);
    expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
    expect(t.members.list).not.toHaveBeenCalled();
    expect(t.members.changeRole).not.toHaveBeenCalled();
    expect(t.members.remove).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("%s: a malformed organization id is 400", async (method, _url, body) => {
    const url = _url.replace(ORG_ID, "not-a-uuid");
    const res = await api()
      [method === "GET" ? "get" : method === "PATCH" ? "patch" : "delete"](url)
      .set(auth())
      .send(body);
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe("VALIDATION_FAILED");
    expect(problem.errors?.[0]?.path).toBe("orgId");
    expect(t.membership.findRole).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("%s: requires authentication", async (method, url) => {
    const res =
      await api()[method === "GET" ? "get" : method === "PATCH" ? "patch" : "delete"](url);
    expect(res.status).toBe(401);
  });

  it.each(["MANAGER", "SALES_REP"] as const)(
    "%s may list but gets 403 FORBIDDEN on PATCH and DELETE",
    async (role) => {
      t.membership.findRole.mockResolvedValue(role);
      expect((await api().get(base()).set(auth())).status).toBe(200);
      for (const res of [
        await api().patch(`${base()}/${TARGET_ID}`).set(auth()).send({ role: "ADMIN" }),
        await api().delete(`${base()}/${TARGET_ID}`).set(auth()),
      ]) {
        expect(res.status).toBe(403);
        expect(res.headers["content-type"]).toContain("application/problem+json");
        expect(problemDetailsSchema.parse(res.body).code).toBe("FORBIDDEN");
      }
      expect(t.members.changeRole).not.toHaveBeenCalled();
      expect(t.members.remove).not.toHaveBeenCalled();
    },
  );

  it("passes the membership lookup the caller's own id and the route's org id", async () => {
    await api().get(base()).set(auth());
    expect(t.membership.findRole.mock.calls[0]?.slice(1)).toEqual([ORG_ID, TEST_USER_ID]);
  });
});

describe("GET /organizations/:orgId/members", () => {
  it("returns a page without a cursor when everything fits", async () => {
    t.members.list.mockResolvedValue([member(1, "OWNER"), member(2)]);
    const res = await api().get(base()).set(auth());
    expect(res.status).toBe(200);
    const page = memberPageSchema.parse(res.body);
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeNull();
    // limit 25 by default; one extra row is requested.
    expect(t.members.list.mock.calls[0]?.[1]).toBe(ORG_ID);
    expect(t.members.list.mock.calls[0]?.[2]).toBe(26);
  });

  it("emits a (displayName, userId) cursor when there is another page, and reads it back", async () => {
    t.members.list.mockResolvedValue([member(1), member(2), member(3)]);
    const first = await api().get(`${base()}?limit=2`).set(auth());
    const page = memberPageSchema.parse(first.body);
    expect(page.items.map((m) => m.userId)).toEqual([member(1).userId, member(2).userId]);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeNameIdCursor(page.nextCursor ?? "")).toEqual({
      name: "Member 02",
      id: member(2).userId,
    });

    t.members.list.mockResolvedValue([member(3)]);
    await api()
      .get(`${base()}?limit=2&cursor=${page.nextCursor ?? ""}`)
      .set(auth());
    expect(t.members.list.mock.calls[1]?.[3]).toEqual({ name: "Member 02", id: member(2).userId });
  });

  it.each(["limit=0", "limit=101", "limit=abc", "cursor=%25%25"])("rejects %s", async (qs) => {
    const res = await api().get(`${base()}?${qs}`).set(auth());
    expect(res.status).toBe(400);
    expect(problemDetailsSchema.parse(res.body).code).toBe("VALIDATION_FAILED");
  });
});

describe("PATCH /organizations/:orgId/members/:userId", () => {
  it("changes the role, returns the member and logs the operation", async () => {
    t.membership.findRole.mockResolvedValueOnce("OWNER").mockResolvedValueOnce("SALES_REP");
    t.members.find.mockResolvedValue({ ...member(1), userId: TARGET_ID, role: "MANAGER" });
    const res = await api().patch(`${base()}/${TARGET_ID}`).set(auth()).send({ role: "MANAGER" });
    expect(res.status).toBe(200);
    expect(memberSchema.parse(res.body)).toMatchObject({ userId: TARGET_ID, role: "MANAGER" });
    expect(t.members.changeRole.mock.calls[0]?.slice(1)).toEqual([ORG_ID, TARGET_ID, "MANAGER"]);
    const log = t.logs.lines().find((line) => line["operation"] === "member.role_change");
    expect(log).toMatchObject({
      organizationId: ORG_ID,
      userId: TEST_USER_ID,
      targetUserId: TARGET_ID,
      fromRole: "SALES_REP",
      toRole: "MANAGER",
      level: 30,
    });
    expect(log?.["durationMs"]).toEqual(expect.any(Number));
  });

  it("answers 404 for a target who is not a member, without calling the RPC", async () => {
    t.membership.findRole.mockResolvedValueOnce("OWNER").mockResolvedValueOnce(null);
    const res = await api().patch(`${base()}/${TARGET_ID}`).set(auth()).send({ role: "ADMIN" });
    expect(res.status).toBe(404);
    expect(t.members.changeRole).not.toHaveBeenCalled();
  });

  it("answers 404 when the member vanishes between the RPC and the read", async () => {
    t.membership.findRole.mockResolvedValueOnce("OWNER").mockResolvedValueOnce("SALES_REP");
    t.members.find.mockResolvedValueOnce(null);
    const res = await api().patch(`${base()}/${TARGET_ID}`).set(auth()).send({ role: "ADMIN" });
    expect(res.status).toBe(404);
    expect(t.members.changeRole).toHaveBeenCalled();
  });

  it.each([
    ["FORBIDDEN", 403],
    ["LAST_OWNER", 409],
    ["NOT_FOUND", 404],
  ] as const)("maps an RPC %s error to %i", async (code, status) => {
    t.membership.findRole.mockResolvedValueOnce("OWNER").mockResolvedValueOnce("OWNER");
    t.members.changeRole.mockRejectedValue(new DomainError(code));
    const res = await api().patch(`${base()}/${TARGET_ID}`).set(auth()).send({ role: "ADMIN" });
    expect(res.status).toBe(status);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(problemDetailsSchema.parse(res.body).code).toBe(code);
  });

  it.each([
    ["unknown role", { role: "GOD" }, "Choose a role: Owner, Admin, Manager or Sales rep"],
    ["missing role", {}, "Choose a role: Owner, Admin, Manager or Sales rep"],
    ["extra field", { role: "ADMIN", userId: TARGET_ID }, "Only the role can be changed"],
  ])("rejects %s with a human message", async (_label, body, message) => {
    const res = await api().patch(`${base()}/${TARGET_ID}`).set(auth()).send(body);
    expect(res.status).toBe(400);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe("VALIDATION_FAILED");
    expect(problem.errors?.map((e) => e.message)).toEqual([message]);
    expect(t.members.changeRole).not.toHaveBeenCalled();
  });

  it("rejects a malformed user id with 400", async () => {
    const res = await api().patch(`${base()}/nope`).set(auth()).send({ role: "ADMIN" });
    expect(res.status).toBe(400);
  });
});

describe("DELETE /organizations/:orgId/members/:userId", () => {
  it("removes the member: 204, empty body, logged", async () => {
    t.membership.findRole.mockResolvedValueOnce("ADMIN").mockResolvedValueOnce("SALES_REP");
    const res = await api().delete(`${base()}/${TARGET_ID}`).set(auth());
    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expect(t.members.remove.mock.calls[0]?.slice(1)).toEqual([ORG_ID, TARGET_ID]);
    const log = t.logs.lines().find((line) => line["operation"] === "member.remove");
    expect(log).toMatchObject({
      organizationId: ORG_ID,
      targetUserId: TARGET_ID,
      fromRole: "SALES_REP",
    });
  });

  it("maps an RPC LAST_OWNER error to 409", async () => {
    t.membership.findRole.mockResolvedValueOnce("OWNER").mockResolvedValueOnce("OWNER");
    t.members.remove.mockRejectedValue(new DomainError("LAST_OWNER"));
    const res = await api().delete(`${base()}/${randomUUID()}`).set(auth());
    expect(res.status).toBe(409);
    expect(problemDetailsSchema.parse(res.body).code).toBe("LAST_OWNER");
  });

  it("answers 404 for a target who is not a member, without calling the RPC", async () => {
    t.membership.findRole.mockResolvedValueOnce("OWNER").mockResolvedValueOnce(null);
    const res = await api().delete(`${base()}/${TARGET_ID}`).set(auth());
    expect(res.status).toBe(404);
    expect(t.members.remove).not.toHaveBeenCalled();
  });
});
