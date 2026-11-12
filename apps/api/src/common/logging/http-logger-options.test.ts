import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "@atlas/logger";
import type { ApiConfig } from "@atlas/config";
import { createHttpLoggerOptions } from "./http-logger.js";

vi.mock("@atlas/logger", () => ({ createLogger: vi.fn(() => ({})) }));

function config(nodeEnv: ApiConfig["nodeEnv"]): ApiConfig {
  return {
    nodeEnv,
    port: 4000,
    logLevel: "info",
    webOrigin: "http://localhost:3000",
    redisUrl: "redis://localhost:6379",
    supabase: {
      url: "http://127.0.0.1:54321",
      publishableKey: "test-publishable-key",
      serviceRoleKey: "test-service-role-key",
    },
  };
}

const logged = () => vi.mocked(createLogger).mock.calls.map((call) => call[0]);

describe("createHttpLoggerOptions", () => {
  beforeEach(() => {
    vi.mocked(createLogger).mockClear();
  });

  it("requests pretty output in development without an injected destination", () => {
    createHttpLoggerOptions(config("development"));
    expect(logged()).toEqual([{ level: "info", name: "atlas-api", pretty: true }]);
  });

  it("stays JSON in production and always forwards an injected destination", () => {
    const destination = { write: vi.fn() };
    createHttpLoggerOptions(config("production"), destination);
    expect(logged()).toEqual([{ level: "info", name: "atlas-api", pretty: false, destination }]);
    createHttpLoggerOptions(config("development"), destination);
    expect(logged()[1]).toMatchObject({ pretty: false, destination });
  });

  it("reads the request id for log bindings, defaulting to unknown", () => {
    const options = createHttpLoggerOptions(config("test"), { write: vi.fn() });
    expect(options.genReqId?.({ id: "req_abc" } as never, {} as never)).toBe("req_abc");
    expect(options.genReqId?.({} as never, {} as never)).toBe("unknown");
  });
});
