import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import type { ApiConfig } from "@atlas/config";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { OpenApiController } from "../src/openapi/openapi.controller.js";
import { httpServer } from "./support/test-app.js";

// The public OpenAPI document (D-045): served as JSON outside production, 404 like any
// unknown route inside it.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
});

afterAll(async () => {
  await app.close();
});

describe("GET /api/v1/docs", () => {
  it("serves the OpenAPI 3.1 document including key routes", async () => {
    const res = await request(httpServer(app)).get("/api/v1/docs").expect(200);
    expect(res.headers["content-type"]).toContain("application/json");
    const body = res.body as { openapi: string; paths: Record<string, unknown> };
    expect(body.openapi).toMatch(/^3\.1\./);
    for (const path of ["/health/live", "/organizations/{orgId}/deals", "/docs"]) {
      expect(body.paths, path).toHaveProperty(path);
    }
  });

  it("answers 404 in production like any unknown route", () => {
    const prod = { ...config, nodeEnv: "production" } as ApiConfig;
    const controller = new OpenApiController(prod);
    try {
      controller.get();
      expect.unreachable("production docs must 404");
    } catch (error) {
      expect(error).toMatchObject({ code: "NOT_FOUND" });
    }
  });
});
