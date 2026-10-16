import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupTestUsers, createTestUser } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { meResponseSchema, problemDetailsSchema } from "@atlas/contracts";
import { httpServer } from "./support/test-app.js";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";

// Runs against local Supabase (real Auth, real ES256 JWKS, real RLS).
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  alice = await createTestUser({ displayName: "Alice Integration" });
  bob = await createTestUser({ displayName: "Bob Integration" });
});

afterAll(async () => {
  await app.close();
  await cleanupTestUsers();
});

describe("GET /api/v1/me (real Supabase Auth, JWKS and RLS)", () => {
  it("returns each caller's own profile", async () => {
    for (const user of [alice, bob]) {
      const res = await request(httpServer(app))
        .get("/api/v1/me")
        .set("Authorization", `Bearer ${user.accessToken}`);
      expect(res.status).toBe(200);
      expect(meResponseSchema.parse(res.body)).toEqual({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        avatarUrl: null,
      });
    }
  });

  it("rejects a tampered token", async () => {
    const [header = "", payload = "", signature = ""] = alice.accessToken.split(".");
    const flipped = (signature.startsWith("A") ? "B" : "A") + signature.slice(1);
    const res = await request(httpServer(app))
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${header}.${payload}.${flipped}`);
    expect(res.status).toBe(401);
    expect(problemDetailsSchema.parse(res.body).code).toBe("AUTH_INVALID_TOKEN");
  });

  it("rejects the publishable key used as a Bearer token", async () => {
    const res = await request(httpServer(app))
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${config.supabase.publishableKey}`);
    expect(res.status).toBe(401);
  });

  it("requires a token", async () => {
    const res = await request(httpServer(app)).get("/api/v1/me");
    expect(res.status).toBe(401);
    expect(problemDetailsSchema.parse(res.body).code).toBe("AUTH_REQUIRED");
  });
});
