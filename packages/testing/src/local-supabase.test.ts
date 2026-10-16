import { describe, expect, it, vi } from "vitest";
import { assertNotProduction, getLocalSupabase } from "./local-supabase.js";

const status = () => ({
  API_URL: "http://status.test",
  PUBLISHABLE_KEY: "status-pub",
  SERVICE_ROLE_KEY: "status-svc",
});

describe("getLocalSupabase", () => {
  it("uses the environment and never runs `supabase status` when all three are set", () => {
    const readStatus = vi.fn(status);
    const result = getLocalSupabase({
      env: {
        SUPABASE_URL: "http://env.test",
        SUPABASE_PUBLISHABLE_KEY: "env-pub",
        SUPABASE_SERVICE_ROLE_KEY: "env-svc",
      },
      readStatus,
    });
    expect(result).toEqual({
      url: "http://env.test",
      publishableKey: "env-pub",
      serviceRoleKey: "env-svc",
    });
    expect(readStatus).not.toHaveBeenCalled();
  });

  it("falls back to `supabase status` for anything the environment lacks", () => {
    const result = getLocalSupabase({
      env: { SUPABASE_URL: "http://env.test", SUPABASE_PUBLISHABLE_KEY: "" },
      readStatus: status,
    });
    expect(result).toEqual({
      url: "http://env.test",
      publishableKey: "status-pub",
      serviceRoleKey: "status-svc",
    });
  });

  it("explains itself when the stack is not running, without echoing status output", () => {
    expect(() =>
      getLocalSupabase({
        env: {},
        readStatus: () => {
          throw new Error("secret-ish output");
        },
      }),
    ).toThrow(/Is local Supabase running/);
    expect(() => getLocalSupabase({ env: {}, readStatus: () => ({}) })).toThrow(/did not provide/);
  });

  it("refuses to run in production", () => {
    expect(() => {
      assertNotProduction({ NODE_ENV: "production" });
    }).toThrow(/test-only/);
    expect(() => getLocalSupabase({ env: { NODE_ENV: "production" }, readStatus: status })).toThrow(
      /test-only/,
    );
    expect(() => {
      assertNotProduction({ NODE_ENV: "test" });
    }).not.toThrow();
  });
});
