import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { problemDetailsSchema } from "@atlas/contracts";
import { httpServer, createTestApp, mintToken, TEST_USER_ID } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.app.close();
});
beforeEach(() => {
  t.logs.clear();
  t.findProfile.mockResolvedValue({ id: TEST_USER_ID, displayName: "Test User", avatarUrl: null });
});

describe("request IDs", () => {
  it("puts the same ID in the body and the header", async () => {
    const res = await request(httpServer(t.app)).get("/api/v1/me");
    const header = res.headers["x-request-id"];
    expect(header).toMatch(/^req_[0-9a-f]{32}$/);
    expect(problemDetailsSchema.parse(res.body).requestId).toBe(header);
  });

  it("echoes a valid incoming ID", async () => {
    const res = await request(httpServer(t.app))
      .get("/api/v1/me")
      .set("X-Request-ID", "client-id-1");
    expect(res.headers["x-request-id"]).toBe("client-id-1");
    expect(problemDetailsSchema.parse(res.body).requestId).toBe("client-id-1");
  });

  it("replaces an invalid incoming ID", async () => {
    const res = await request(httpServer(t.app)).get("/api/v1/me").set("X-Request-ID", "bad id!");
    expect(res.headers["x-request-id"]).toMatch(/^req_[0-9a-f]{32}$/);
  });

  it("is set on /health/live, which needs no token", async () => {
    const res = await request(httpServer(t.app)).get("/health/live");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(res.headers["x-request-id"]).toBeTruthy();
  });
});

describe("Problem Details", () => {
  it("answers unknown routes with a 404 problem", async () => {
    const token = await mintToken(t.keys.privateKey);
    const res = await request(httpServer(t.app))
      .get("/api/v1/nope")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
  });

  it("answers an unknown route without a token with 404 (guards only run on matched routes)", async () => {
    const res = await request(httpServer(t.app)).get("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
  });

  it("hides internal errors behind a generic 500", async () => {
    t.findProfile.mockRejectedValue(new Error("db password is hunter2"));
    const token = await mintToken(t.keys.privateKey);
    const res = await request(httpServer(t.app))
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(500);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    const body = problemDetailsSchema.parse(res.body);
    expect(body.code).toBe("INTERNAL_ERROR");
    expect(body.detail).toBe("An unexpected error occurred.");
    expect(JSON.stringify(res.body)).not.toContain("hunter2");
    const errorLog = t.logs
      .lines()
      .find((line) => line["msg"] === "Unhandled error while processing request");
    expect(errorLog?.["requestId"]).toBe(body.requestId);
    expect(errorLog?.["err"]).toBeDefined();
  });

  it("maps a missing profile to 404 NOT_FOUND", async () => {
    t.findProfile.mockResolvedValue(null);
    const token = await mintToken(t.keys.privateKey);
    const res = await request(httpServer(t.app))
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
  });
});
