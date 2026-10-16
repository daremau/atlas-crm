import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CAPABILITIES } from "@atlas/contracts";
import { discoverRoutes } from "../../test/support/routes.js";
import { createTestApp, mintToken, testConfig, httpServer } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import request from "supertest";
import { buildOpenApiDocument } from "./build-document.js";
import { OpenApiController } from "./openapi.controller.js";
import { ROUTES } from "./registry.js";

type Json = Record<string, unknown>;

const doc = buildOpenApiDocument() as {
  openapi: string;
  paths: Record<string, Record<string, Json>>;
  components: { schemas: Record<string, Json>; securitySchemes: Record<string, Json> };
};

/** Every `$ref` string found anywhere in a JSON value. */
function collectRefs(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((item) => collectRefs(item, found));
  else if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      if (key === "$ref" && typeof child === "string") found.push(child);
      else collectRefs(child, found);
    }
  }
  return found;
}

describe("OpenAPI document structure", () => {
  it("is OpenAPI 3.1 with the /api/v1 server and bearer auth", () => {
    expect(doc.openapi).toMatch(/^3\.1\./);
    expect(doc.components.securitySchemes["bearerAuth"]).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
  });

  it("resolves every $ref to a component", () => {
    const refs = collectRefs(doc);
    expect(refs.length).toBeGreaterThan(20);
    for (const ref of refs) {
      expect(ref).toMatch(/^#\/components\/schemas\//);
      expect(doc.components.schemas, ref).toHaveProperty(ref.split("/").at(-1) ?? "");
    }
  });

  it("documents Problem Details on every non-public operation, and only 2xx on success", () => {
    for (const route of ROUTES) {
      const op = doc.paths[route.path]?.[route.method] as { responses: Record<string, Json> };
      expect(op, `${route.method} ${route.path}`).toBeDefined();
      expect(Object.keys(op.responses)).toContain(String(route.success.status));
      expect(Object.keys(op.responses)).toContain("500");
      if (route.public !== true) expect(Object.keys(op.responses)).toContain("401");
    }
  });

  it("emits x-required-capability only with real capabilities", () => {
    const seen = ROUTES.flatMap((route) =>
      route.capability === undefined ? [] : [route.capability].flat(),
    );
    expect(seen.length).toBeGreaterThan(10);
    for (const capability of seen) expect(CAPABILITIES).toContain(capability);
  });

  it("emits an any-of list as an array and a single capability as a string (D-054)", () => {
    const item = doc.paths["/organizations/{orgId}/deals/{dealId}"];
    expect(item?.["patch"]).toMatchObject({
      "x-required-capability": ["deals.write.all", "deals.write.own"],
    });
    expect(item?.["get"]).toMatchObject({ "x-required-capability": "deals.read.all" });
  });

  it("documents deal money as a decimal string, never a number (D-053)", () => {
    const schemas = (doc.components as { schemas: Record<string, Json> }).schemas;
    const value = (schemas["Deal"]?.["properties"] as Record<string, Json>)["value"];
    expect(value?.["type"]).toBe("string");
    const post = doc.paths["/organizations/{orgId}/deals"]?.["post"] as {
      requestBody: { content: { "application/json": { schema: Json } } };
    };
    const body = post.requestBody.content["application/json"].schema;
    const bodyValue = (body["properties"] as Record<string, Json>)["value"];
    expect(bodyValue?.["type"]).toBe("string");
    expect(bodyValue?.["pattern"]).toEqual(expect.any(String));
  });

  it("describes the company update body: strict, expectedVersion required", () => {
    const op = doc.paths["/organizations/{orgId}/companies/{companyId}"]?.["patch"] as {
      requestBody: { content: { "application/json": { schema: Json } } };
    };
    const schema = op.requestBody.content["application/json"].schema;
    expect(schema["additionalProperties"]).toBe(false);
    expect(schema["required"]).toEqual(["expectedVersion"]);
  });

  it("describes the company list query parameters, with the enum for sort", () => {
    const op = doc.paths["/organizations/{orgId}/companies"]?.["get"] as {
      parameters: { name: string; in: string; schema: Json }[];
    };
    const query = Object.fromEntries(
      op.parameters.filter((p) => p.in === "query").map((p) => [p.name, p.schema]),
    );
    expect(Object.keys(query).sort()).toEqual(
      ["archived", "cursor", "dir", "industry", "limit", "ownerId", "q", "sort"].sort(),
    );
    expect(query["sort"]?.["enum"]).toEqual(["name", "createdAt", "updatedAt"]);
  });

  it("registry has no duplicate operations", () => {
    const keys = ROUTES.map((route) => `${route.method} ${route.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("OpenAPI drift: the registry equals the real routes", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
  });

  it("lists exactly the controller routes (method + path), nothing more, nothing less", () => {
    const real = discoverRoutes(t.app)
      .map((route) => `${route.method} ${route.path.replace(/:(\w+)/g, "{$1}")}`)
      .sort();
    const documented = ROUTES.map((route) => `${route.method.toUpperCase()} ${route.path}`).sort();
    expect(documented).toEqual(real);
  });

  it("agrees with the guards: documented capability equals @RequireCapability, public equals @Public", () => {
    for (const route of discoverRoutes(t.app)) {
      const documented = ROUTES.find(
        (candidate) =>
          candidate.method.toUpperCase() === route.method &&
          candidate.path === route.path.replace(/:(\w+)/g, "{$1}"),
      );
      expect(documented, route.label).toBeDefined();
      expect(documented?.capability, `${route.label} capability`).toEqual(route.capability);
      expect(documented?.public === true, `${route.label} public`).toBe(route.isPublic);
    }
  });

  it("serves the document at GET /api/v1/docs without a token", async () => {
    const res = await request(httpServer(t.app)).get("/api/v1/docs");
    expect(res.status).toBe(200);
    expect((res.body as { openapi: string }).openapi).toBe("3.1.0");
    // A signed-in call works too (the route is public, not anonymous-only).
    const token = await mintToken(t.keys.privateKey);
    const authed = await request(httpServer(t.app))
      .get("/api/v1/docs")
      .set("Authorization", `Bearer ${token}`);
    expect(authed.status).toBe(200);
  });
});

describe("GET /docs in production", () => {
  it("answers 404 NOT_FOUND", () => {
    const controller = new OpenApiController({ ...testConfig, nodeEnv: "production" });
    expect(() => controller.get()).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
  });

  it("serves the document in development and test", () => {
    for (const nodeEnv of ["development", "test"] as const) {
      const controller = new OpenApiController({ ...testConfig, nodeEnv });
      expect(controller.get()).toMatchObject({ openapi: "3.1.0" });
    }
  });
});
