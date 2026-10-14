import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { meResponseSchema, problemDetailsSchema } from "@atlas/contracts";
import { httpServer } from "./support/test-app.js";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";

// Runs against local Supabase (real Auth, real ES256 JWKS, real RLS).
loadEnvFileIfPresent();
const config = loadApiConfig();

interface TestUser {
  id: string;
  email: string;
  displayName: string;
  accessToken: string;
}

async function signUp(displayName: string): Promise<TestUser> {
  const client = createClient(config.supabase.url, config.supabase.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const email = `int-${randomUUID()}@example.com`;
  const { data, error } = await client.auth.signUp({
    email,
    password: `pw-${randomUUID()}`,
    options: { data: { display_name: displayName } },
  });
  if (error || !data.session || !data.user) {
    throw new Error(`sign-up failed: ${error?.message ?? "no session (email confirmation on?)"}`);
  }
  return { id: data.user.id, email, displayName, accessToken: data.session.access_token };
}

let app: INestApplication;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication({ bufferLogs: true });
  configureApp(app);
  await app.init();
  alice = await signUp("Alice Integration");
  bob = await signUp("Bob Integration");
});

afterAll(async () => {
  await app.close();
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
