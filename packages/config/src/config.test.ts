import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  ConfigError,
  loadApiConfig,
  loadEnvFileIfPresent,
  loadWebConfig,
  loadWorkerConfig,
} from "./index.js";
import { webConfigSchema } from "./web.js";

const SECRET = "s3cr3t-value-that-must-never-leak";

const validApiEnv = {
  REDIS_URL: "redis://localhost:6379",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example",
  SUPABASE_SERVICE_ROLE_KEY: SECRET,
};

const validWorkerEnv = {
  REDIS_URL: "redis://localhost:6379",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_SERVICE_ROLE_KEY: SECRET,
};

const validWebEnv = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example",
};

function configError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected ConfigError to be thrown");
}

describe("loadApiConfig", () => {
  it("parses a valid environment into a camelCase config", () => {
    const config = loadApiConfig({
      ...validApiEnv,
      NODE_ENV: "production",
      API_PORT: "8080",
      LOG_LEVEL: "debug",
      WEB_ORIGIN: "https://app.example.com",
    });
    expect(config).toEqual({
      nodeEnv: "production",
      port: 8080,
      logLevel: "debug",
      webOrigin: "https://app.example.com",
      redisUrl: "redis://localhost:6379",
      supabase: {
        url: "http://127.0.0.1:54321",
        publishableKey: "sb_publishable_example",
        serviceRoleKey: SECRET,
      },
    });
  });

  it("applies defaults for optional variables", () => {
    const config = loadApiConfig(validApiEnv);
    expect(config.nodeEnv).toBe("development");
    expect(config.port).toBe(4000);
    expect(config.logLevel).toBe("info");
    expect(config.webOrigin).toBe("http://localhost:3000");
  });

  it("treats blank values as unset", () => {
    const config = loadApiConfig({ ...validApiEnv, API_PORT: "", LOG_LEVEL: "  " });
    expect(config.port).toBe(4000);
    expect(config.logLevel).toBe("info");
  });

  it("returns a frozen config", () => {
    const config = loadApiConfig(validApiEnv);
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.supabase)).toBe(true);
  });

  it("lists every missing required variable", () => {
    const error = configError(() => loadApiConfig({}));
    expect(error.issues.map((issue) => issue.name)).toEqual([
      "REDIS_URL",
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]);
    expect(error.message).toContain("SUPABASE_URL: is required but not set");
    expect(error.message).toContain("SUPABASE_PUBLISHABLE_KEY: is required but not set");
  });

  it.each([
    ["SUPABASE_URL", "not-a-url"],
    ["SUPABASE_URL", "ftp://example.com"],
    ["API_PORT", "70000"],
    ["API_PORT", "0"],
    ["API_PORT", "abc"],
    ["API_PORT", "80.5"],
    ["LOG_LEVEL", "verbose"],
    ["NODE_ENV", "staging"],
    ["WEB_ORIGIN", "nope"],
  ])("rejects malformed %s=%s", (name, value) => {
    const error = configError(() => loadApiConfig({ ...validApiEnv, [name]: value }));
    expect(error.issues.map((issue) => issue.name)).toEqual([name]);
    expect(error.message).not.toContain(value);
  });

  it("reports all invalid variables at once", () => {
    const error = configError(() =>
      loadApiConfig({ SUPABASE_URL: "bad", API_PORT: "70000", LOG_LEVEL: "loud" }),
    );
    expect(error.issues.map((issue) => issue.name)).toEqual([
      "API_PORT",
      "LOG_LEVEL",
      "REDIS_URL",
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]);
  });

  it("never includes a value in the error message", () => {
    const leaky = {
      SUPABASE_URL: `http://user:${SECRET}@not a url`,
      SUPABASE_PUBLISHABLE_KEY: SECRET,
      API_PORT: SECRET,
      LOG_LEVEL: SECRET,
      NODE_ENV: SECRET,
      WEB_ORIGIN: SECRET,
    };
    const error = configError(() => loadApiConfig(leaky));
    expect(error.issues.length).toBeGreaterThan(0);
    expect(error.message).not.toContain(SECRET);
    expect(JSON.stringify(error.issues)).not.toContain(SECRET);
  });

  it("accepts an OTLP endpoint and omits it by default", () => {
    expect(loadApiConfig(validApiEnv).otelExporterEndpoint).toBeUndefined();
    const config = loadApiConfig({
      ...validApiEnv,
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318",
    });
    expect(config.otelExporterEndpoint).toBe("http://localhost:4318");
    const bad = configError(() =>
      loadApiConfig({ ...validApiEnv, OTEL_EXPORTER_OTLP_ENDPOINT: "not-a-url" }),
    );
    expect(bad.issues.map((issue) => issue.name)).toEqual(["OTEL_EXPORTER_OTLP_ENDPOINT"]);
  });

  it("accepts a metrics port and omits it by default", () => {
    expect(loadApiConfig(validApiEnv).metricsPort).toBeUndefined();
    expect(loadApiConfig({ ...validApiEnv, METRICS_PORT: "9464" }).metricsPort).toBe(9464);
    const bad = configError(() => loadApiConfig({ ...validApiEnv, METRICS_PORT: "99999" }));
    expect(bad.issues.map((issue) => issue.name)).toEqual(["METRICS_PORT"]);
  });
});

describe("loadWorkerConfig", () => {
  it("parses a valid environment", () => {
    expect(loadWorkerConfig(validWorkerEnv)).toEqual({
      nodeEnv: "development",
      logLevel: "info",
      redisUrl: "redis://localhost:6379",
      supabase: { url: "http://127.0.0.1:54321", serviceRoleKey: SECRET },
    });
  });

  it("accepts rediss:// URLs", () => {
    const config = loadWorkerConfig({
      ...validWorkerEnv,
      REDIS_URL: "rediss://cache.example.com:6380",
    });
    expect(config.redisUrl).toBe("rediss://cache.example.com:6380");
  });

  it("lists every missing required variable", () => {
    const error = configError(() => loadWorkerConfig({}));
    expect(error.issues.map((issue) => issue.name)).toEqual([
      "REDIS_URL",
      "SUPABASE_URL",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]);
  });

  it("rejects a non-redis REDIS_URL without echoing it", () => {
    const value = "http://localhost:6379";
    const error = configError(() => loadWorkerConfig({ ...validWorkerEnv, REDIS_URL: value }));
    expect(error.issues.map((issue) => issue.name)).toEqual(["REDIS_URL"]);
    expect(error.message).not.toContain(value);
  });

  it("never includes the service-role key in an error message", () => {
    const error = configError(() =>
      loadWorkerConfig({ ...validWorkerEnv, REDIS_URL: "nope", SUPABASE_URL: "nope" }),
    );
    expect(error.issues.map((issue) => issue.name)).toEqual(["REDIS_URL", "SUPABASE_URL"]);
    expect(error.message).not.toContain(SECRET);
  });

  it("accepts an OTLP endpoint and omits it by default", () => {
    expect(loadWorkerConfig(validWorkerEnv).otelExporterEndpoint).toBeUndefined();
    const config = loadWorkerConfig({
      ...validWorkerEnv,
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318",
    });
    expect(config.otelExporterEndpoint).toBe("http://localhost:4318");
  });

  it("accepts a metrics port and omits it by default", () => {
    expect(loadWorkerConfig(validWorkerEnv).metricsPort).toBeUndefined();
    expect(loadWorkerConfig({ ...validWorkerEnv, METRICS_PORT: "9465" }).metricsPort).toBe(9465);
  });
});

describe("loadWebConfig", () => {
  it("parses a valid environment and defaults the API URL", () => {
    expect(loadWebConfig(validWebEnv)).toEqual({
      supabase: { url: "http://127.0.0.1:54321", publishableKey: "sb_publishable_example" },
      apiUrl: "http://localhost:4000",
    });
  });

  it("lists every missing required variable", () => {
    const error = configError(() => loadWebConfig({}));
    expect(error.issues.map((issue) => issue.name)).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    ]);
  });

  it("only declares NEXT_PUBLIC_ variables and no secrets", () => {
    const names = Object.keys(webConfigSchema.in.shape);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name).toMatch(/^NEXT_PUBLIC_/);
      expect(name).not.toMatch(/SERVICE_ROLE|SECRET/);
    }
  });
});

describe("loadEnvFileIfPresent", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-config-"));
  const touched = ["ATLAS_TEST_FROM_FILE", "ATLAS_TEST_OVERRIDDEN", "ATLAS_TEST_EMPTY"];

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  afterEach(() => {
    for (const name of touched) {
      Reflect.deleteProperty(process.env, name);
    }
  });

  it("returns false and does nothing when the file is missing", () => {
    expect(loadEnvFileIfPresent(join(dir, "missing.env"))).toBe(false);
  });

  it("loads variables from the file", () => {
    const file = join(dir, "load.env");
    writeFileSync(file, "ATLAS_TEST_FROM_FILE=from-file\n");
    expect(loadEnvFileIfPresent(file)).toBe(true);
    expect(process.env["ATLAS_TEST_FROM_FILE"]).toBe("from-file");
  });

  it("lets variables already in the real environment win over the file", () => {
    const file = join(dir, "precedence.env");
    writeFileSync(file, "ATLAS_TEST_OVERRIDDEN=from-file\nATLAS_TEST_EMPTY=from-file\n");
    process.env["ATLAS_TEST_OVERRIDDEN"] = "from-shell";
    process.env["ATLAS_TEST_EMPTY"] = "";
    loadEnvFileIfPresent(file);
    expect(process.env["ATLAS_TEST_OVERRIDDEN"]).toBe("from-shell");
    expect(process.env["ATLAS_TEST_EMPTY"]).toBe("");
  });
});
