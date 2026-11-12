import request from "supertest";
import { errors, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { problemDetailsSchema } from "@atlas/contracts";
import type { ErrorCode } from "@atlas/contracts";
import {
  httpServer,
  createTestApp,
  createTestKeys,
  mintToken,
  TEST_ISSUER,
  TEST_USER_ID,
} from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.app.close();
});

const ME = "/api/v1/me";

function expectProblem(res: request.Response, code: ErrorCode, status: number): void {
  expect(res.status).toBe(status);
  expect(res.headers["content-type"]).toContain("application/problem+json");
  const body = problemDetailsSchema.parse(res.body);
  expect(body.code).toBe(code);
  expect(body.requestId).toBe(res.headers["x-request-id"]);
}

describe("authentication", () => {
  it("returns the profile for a valid token", async () => {
    const token = await mintToken(t.keys.privateKey);
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: TEST_USER_ID,
      email: "user@example.com",
      displayName: "Test User",
      avatarUrl: null,
    });
  });

  it("accepts the scheme case-insensitively", async () => {
    const token = await mintToken(t.keys.privateKey);
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `bEaReR ${token}`);
    expect(res.status).toBe(200);
  });

  it("rejects a missing Authorization header", async () => {
    expectProblem(await request(httpServer(t.app)).get(ME), "AUTH_REQUIRED", 401);
  });

  it.each(["Basic abc", "Bearer", "Bearer a b", "Bearer  a", "abc"])(
    "rejects malformed header %j",
    async (header) => {
      const res = await request(httpServer(t.app)).get(ME).set("Authorization", header);
      expectProblem(res, "AUTH_INVALID_TOKEN", 401);
    },
  );

  it("rejects a garbage token", async () => {
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", "Bearer not.a.jwt");
    expectProblem(res, "AUTH_INVALID_TOKEN", 401);
  });

  it("rejects an HS256-signed token", async () => {
    const token = await new SignJWT({ role: "authenticated" })
      .setProtectedHeader({ alg: "HS256", kid: "test-key" })
      .setIssuer(TEST_ISSUER)
      .setAudience("authenticated")
      .setSubject(TEST_USER_ID)
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode("a-shared-secret-of-at-least-32-bytes!!"));
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expectProblem(res, "AUTH_INVALID_TOKEN", 401);
  });

  it("rejects a token signed by an unknown key", async () => {
    const other = await createTestKeys();
    const token = await mintToken(other.privateKey);
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expectProblem(res, "AUTH_INVALID_TOKEN", 401);
  });

  it("rejects the wrong issuer", async () => {
    const token = await mintToken(t.keys.privateKey, { issuer: "https://evil.example/auth/v1" });
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expectProblem(res, "AUTH_INVALID_TOKEN", 401);
  });

  it("rejects the wrong audience", async () => {
    const token = await mintToken(t.keys.privateKey, { audience: "other" });
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expectProblem(res, "AUTH_INVALID_TOKEN", 401);
  });

  it("rejects an expired token with AUTH_TOKEN_EXPIRED", async () => {
    const token = await mintToken(t.keys.privateKey, {
      expiresIn: Math.floor(Date.now() / 1000) - 60,
    });
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expectProblem(res, "AUTH_TOKEN_EXPIRED", 401);
  });

  it("rejects a token without sub", async () => {
    const token = await mintToken(t.keys.privateKey, { subject: null });
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expectProblem(res, "AUTH_INVALID_TOKEN", 401);
  });

  it("rejects a non-uuid sub", async () => {
    const token = await mintToken(t.keys.privateKey, { subject: "not-a-uuid" });
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expectProblem(res, "AUTH_INVALID_TOKEN", 401);
  });

  it("accepts a token without an email claim as an empty address", async () => {
    const token = await new SignJWT({ role: "authenticated" })
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setIssuedAt()
      .setIssuer(TEST_ISSUER)
      .setAudience("authenticated")
      .setSubject(TEST_USER_ID)
      .setExpirationTime("5m")
      .sign(t.keys.privateKey);
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: TEST_USER_ID, email: "" });
  });

  it.each(["anon", "service_role"])("rejects role %s", async (role) => {
    const token = await mintToken(t.keys.privateKey, { claims: { role } });
    const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
    expectProblem(res, "AUTH_INVALID_TOKEN", 401);
  });

  describe("JWKS outage is a server error, not a 401", () => {
    afterEach(() => {
      t.setJwks(t.keys.jwks);
    });

    it.each([
      ["JWKSTimeout", () => new errors.JWKSTimeout()],
      ["fetch failed TypeError", () => new TypeError("fetch failed")],
    ])("returns 500 problem+json when the JWKS getter fails with %s", async (_name, makeError) => {
      t.setJwks(() => Promise.reject(makeError()));
      t.logs.clear();
      const token = await mintToken(t.keys.privateKey);
      const res = await request(httpServer(t.app)).get(ME).set("Authorization", `Bearer ${token}`);
      expectProblem(res, "INTERNAL_ERROR", 500);
      expect(problemDetailsSchema.parse(res.body).detail).toBe("An unexpected error occurred.");
      const logged = t.logs
        .lines()
        .find((line) => line["msg"] === "Unhandled error while processing request");
      expect(logged?.["requestId"]).toBe(res.headers["x-request-id"]);
    });
  });
});
