import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { PinoLogger } from "nestjs-pino";
import { z } from "zod";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { testConfig } from "./support/test-app.js";
import type { TestApp } from "./support/test-app.js";
import { createTestApp, httpServer } from "./support/test-app.js";
import { HealthService } from "../src/health/health.service.js";
import type { ReadinessResult } from "../src/health/health.service.js";

const readyBodySchema = z.object({
  status: z.enum(["ok", "unavailable"]),
  checks: z.object({
    postgres: z.object({ status: z.enum(["up", "down"]), latencyMs: z.number() }),
    redis: z.object({ status: z.enum(["up", "down"]), latencyMs: z.number() }),
  }),
});

// Readiness against the real local stack: Postgres and Redis answer, so `/health/ready` is
// 200 with both checks up. The 503 shape is pinned through a stubbed service (no infra trick
// can fail one dependency in isolation inside a shared app), and the service's own Redis
// timeout is exercised directly against a dead port below.
loadEnvFileIfPresent();
describe("GET /health", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  }, 30_000);

  afterAll(async () => {
    await t.app.close();
  });

  it("reports liveness without dependencies", async () => {
    await request(httpServer(t.app)).get("/health/live").expect(200, { status: "ok" });
  });

  it("reports readiness with both dependencies up", async () => {
    const res = await request(httpServer(t.app)).get("/health/ready").expect(200);
    const body = readyBodySchema.parse(res.body);
    expect(body.status).toBe("ok");
    expect(body.checks.postgres.status).toBe("up");
    expect(body.checks.redis.status).toBe("up");
    expect(typeof body.checks.postgres.latencyMs).toBe("number");
    expect(typeof body.checks.redis.latencyMs).toBe("number");
  });
});

describe("GET /health/ready when a dependency is down", () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const down: ReadinessResult = {
      status: "unavailable",
      checks: {
        postgres: { status: "up", latencyMs: 3 },
        redis: { status: "down", latencyMs: 2000 },
      },
    };
    // One app at a time per file (see test-app.ts): the suite above closed its app in its
    // own afterAll before this boots.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(testConfig)],
    })
      .overrideProvider(HealthService)
      .useValue({ checkReady: () => Promise.resolve(down) })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
    configureApp(app);
    await app.init();
  }, 30_000);

  afterAll(async () => {
    await app.close();
  });

  it("returns 503 with the per-dependency breakdown", async () => {
    const res = await request(httpServer(app)).get("/health/ready").expect(503);
    expect(res.body).toEqual({
      status: "unavailable",
      checks: {
        postgres: { status: "up", latencyMs: 3 },
        redis: { status: "down", latencyMs: 2000 },
      },
    });
  });
});

describe("HealthService against a dead Redis", () => {
  it("marks redis down while postgres stays up", async () => {
    const config = loadApiConfig();
    const logs: string[] = [];
    const logger = {
      warn: (fields: unknown, message: string) => {
        logs.push(`${message} ${JSON.stringify(fields)}`);
      },
    } as unknown as PinoLogger;
    const service = new HealthService({ ...config, redisUrl: "redis://localhost:1" }, logger);
    const result = await service.checkReady(500);
    expect(result.status).toBe("unavailable");
    expect(result.checks.redis.status).toBe("down");
    expect(result.checks.postgres.status).toBe("up");
    expect(logs.some((line) => line.includes("Redis readiness check failed"))).toBe(true);
  }, 30_000);
});
