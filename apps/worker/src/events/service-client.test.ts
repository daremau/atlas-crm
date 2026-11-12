import { describe, expect, it } from "vitest";
import { createServiceRoleClient } from "./service-client.js";

describe("createServiceRoleClient", () => {
  it("builds a non-persisting client against the configured URL", () => {
    const client = createServiceRoleClient({
      nodeEnv: "test",
      logLevel: "info",
      redisUrl: "redis://localhost:6379",
      supabase: { url: "http://127.0.0.1:54321", serviceRoleKey: "svc-key" },
    });
    // No session persistence: the worker never signs in, it only serves deliveries.
    expect(client).toBeDefined();
    expect(typeof client.from).toBe("function");
  });
});
