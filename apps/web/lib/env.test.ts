import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("lib/env", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("parses valid public variables", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-placeholder");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "http://localhost:4000");

    const { env } = await import("./env");
    expect(env.supabase.url).toBe("http://localhost:54321");
    expect(env.apiUrl).toBe("http://localhost:4000");
  });

  it("throws when a required variable is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");

    await expect(import("./env")).rejects.toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });
});
