import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { testConfig } from "./support/test-app.js";
import { httpServer } from "./support/test-app.js";

// HTTP hardening against the real pipeline (`configureApp` is shared with production, CRM-057):
// strict CORS from config, helmet headers, and safe error shapes. No database access is needed;
// `/health/live` answers without one.
loadEnvFileIfPresent();
const config = loadApiConfig();

const ALLOWED_ORIGIN = testConfig.webOrigin;
const DENIED_ORIGIN = "https://evil.example";

let app: NestExpressApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
}, 30_000);

afterAll(async () => {
  await app.close();
});

describe("CORS (strict allow-list from config)", () => {
  it("reflects the configured web origin", async () => {
    const res = await request(httpServer(app)).get("/health/live").set("Origin", ALLOWED_ORIGIN);
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
  });

  it("sends no allow-origin header for a foreign origin", async () => {
    const res = await request(httpServer(app)).get("/health/live").set("Origin", DENIED_ORIGIN);
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("sends no CORS headers without an Origin (plain curl)", async () => {
    const res = await request(httpServer(app)).get("/health/live");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers preflight only for the allowed origin", async () => {
    const allowed = await request(httpServer(app))
      .options("/api/v1/organizations")
      .set("Origin", ALLOWED_ORIGIN)
      .set("Access-Control-Request-Method", "POST");
    expect(allowed.status).toBe(204);
    expect(allowed.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
    expect(allowed.headers["access-control-allow-methods"]).toContain("POST");

    const denied = await request(httpServer(app))
      .options("/api/v1/organizations")
      .set("Origin", DENIED_ORIGIN)
      .set("Access-Control-Request-Method", "POST");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("carries CORS headers on error responses too", async () => {
    const res = await request(httpServer(app))
      .get("/api/v1/no-such-route")
      .set("Origin", ALLOWED_ORIGIN);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "NOT_FOUND" });
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
  });
});

describe("helmet security headers", () => {
  it("sets hardening headers and hides the framework", async () => {
    const res = await request(httpServer(app)).get("/health/live");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
