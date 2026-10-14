import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { httpServer, createTestApp, mintToken } from "../../test/support/test-app.js";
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
});

// pino-http logs when the response finishes, which can be just after the client has it.
async function requestCompleted(): Promise<void> {
  await vi.waitFor(() => {
    expect(t.logs.text()).toContain("request completed");
  });
}

describe("request logging", () => {
  it("never logs the token or cookies, and always logs requestId", async () => {
    const res = await request(httpServer(t.app))
      .get("/api/v1/me")
      .set("Authorization", "Bearer eyJFAKE.recognisable-secret-token.SIGNATURE")
      .set("Cookie", "sb-access-token=cookie-secret-value-777");
    expect(res.status).toBe(401);
    await requestCompleted();

    const text = t.logs.text();
    expect(text).not.toContain("recognisable-secret-token");
    expect(text).not.toContain("cookie-secret-value-777");
    expect(text.toLowerCase()).not.toContain("authorization");
    const entry = t.logs.lines().find((line) => line["msg"] === "request completed");
    expect(entry?.["requestId"]).toBe(res.headers["x-request-id"]);
    expect(entry?.["req"]).toEqual({
      id: res.headers["x-request-id"],
      method: "GET",
      url: "/api/v1/me",
    });
    expect(entry?.["res"]).toEqual({ statusCode: 401 });
  });

  it("logs the user id but not the access token for authenticated requests", async () => {
    const token = await mintToken(t.keys.privateKey);
    const res = await request(httpServer(t.app))
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    await requestCompleted();
    expect(t.logs.text()).not.toContain(token);
    const entry = t.logs.lines().find((line) => line["msg"] === "request completed");
    expect(entry?.["userId"]).toBeTypeOf("string");
  });

  it("does not log /health/live", async () => {
    await request(httpServer(t.app)).get("/health/live");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(t.logs.text()).not.toContain("/health/live");
  });
});
