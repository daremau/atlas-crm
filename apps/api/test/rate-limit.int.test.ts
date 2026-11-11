import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { adminAddMember, cleanupTestUsers, createTestOrg, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { RateLimitService } from "../src/rate-limit/rate-limit.service.js";
import { httpServer } from "./support/test-app.js";

// Rate limits against local Supabase + Redis: real fixed windows in Redis plus the real search
// endpoint through the guard. Budgets are per user, so each test below uses fresh users/keys.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let limits: RateLimitService;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  limits = app.get(RateLimitService);
}, 30_000);

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("RateLimitService against Redis", () => {
  it("admits up to the limit, then denies with a TTL-bound retry-after", async () => {
    await limits.ready();
    const key = `rl:int:${randomUUID()}`;
    const window = { limit: 3, windowSec: 60 };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(limits.check(key, window)).resolves.toEqual({
        allowed: true,
        retryAfterSec: 0,
      });
    }
    const denied = await limits.check(key, window);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSec).toBeGreaterThan(0);
    expect(denied.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it("isolates budgets per key", async () => {
    const window = { limit: 1, windowSec: 60 };
    const first = `rl:int:${randomUUID()}`;
    const second = `rl:int:${randomUUID()}`;
    await limits.check(first, window);
    await expect(limits.check(first, window)).resolves.toMatchObject({ allowed: false });
    await expect(limits.check(second, window)).resolves.toMatchObject({ allowed: true });
  });
});

describe("search rate limit end to end", () => {
  it("admits 60 searches, then answers 429 RATE_LIMITED with Retry-After", async () => {
    const owner = await createTestUser({ displayName: "Limited Owner" });
    const org = await createTestOrg(owner, { name: "Limited Org" });
    const path = `/api/v1/organizations/${org.id}/search?q=a`;

    for (let attempt = 0; attempt < 60; attempt += 1) {
      const res = await api().get(path).set(bearer(owner));
      expect(res.status, `attempt ${String(attempt)}`).toBe(200);
    }
    const limited = await api().get(path).set(bearer(owner));
    expect(limited.status).toBe(429);
    const problem = limited.body as { code?: unknown; status?: unknown; requestId?: unknown };
    expect(problem).toMatchObject({ code: "RATE_LIMITED", status: 429 });
    expect(typeof problem.requestId).toBe("string");
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);

    // Another member keeps a fresh budget: limits are per user, not per route.
    const rep = await createTestUser({ displayName: "Limited Rep" });
    await adminAddMember(org.id, rep.id, "SALES_REP");
    const fresh = await api().get(path).set(bearer(rep));
    expect(fresh.status).toBe(200);
  }, 60_000);

  it("still answers 401 without a token", async () => {
    const owner = await createTestUser({ displayName: "Anonymous Check" });
    const org = await createTestOrg(owner, { name: "Anonymous Org" });
    const res = await api().get(`/api/v1/organizations/${org.id}/search?q=a`);
    expect(res.status).toBe(401);
  });
});
