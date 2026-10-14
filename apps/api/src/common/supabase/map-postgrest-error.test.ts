import { describe, expect, it, vi } from "vitest";
import { PostgrestError } from "@supabase/supabase-js";
import type { PinoLogger } from "nestjs-pino";
import { mapPostgrestError } from "./map-postgrest-error.js";

function pgError(code: string, message: string): PostgrestError {
  return new PostgrestError({ message, details: "", hint: "", code });
}

function fakeLogger(): { logger: PinoLogger; error: ReturnType<typeof vi.fn> } {
  const error = vi.fn();
  return { logger: { error } as unknown as PinoLogger, error };
}

describe("mapPostgrestError", () => {
  it("maps a P0001 registry code to that DomainError without logging", () => {
    const { logger, error } = fakeLogger();
    const mapped = mapPostgrestError(pgError("P0001", "ORGANIZATION_SLUG_TAKEN"), logger, "op");
    expect(mapped.code).toBe("ORGANIZATION_SLUG_TAKEN");
    expect(error).not.toHaveBeenCalled();
  });

  it("treats a P0001 message that is not a registry code as internal", () => {
    const { logger, error } = fakeLogger();
    const mapped = mapPostgrestError(pgError("P0001", "something odd"), logger, "op");
    expect(mapped.code).toBe("INTERNAL_ERROR");
    expect(error).toHaveBeenCalledOnce();
  });

  it("does not trust a registry-looking message with another errcode", () => {
    const { logger } = fakeLogger();
    expect(mapPostgrestError(pgError("42501", "NOT_FOUND"), logger, "op").code).toBe(
      "INTERNAL_ERROR",
    );
  });

  it("does not treat inherited object keys as codes", () => {
    const { logger } = fakeLogger();
    expect(mapPostgrestError(pgError("P0001", "toString"), logger, "op").code).toBe(
      "INTERNAL_ERROR",
    );
  });

  it("keeps the original error as the cause and never in the message", () => {
    const { logger } = fakeLogger();
    const original = pgError("23505", "duplicate key secret-detail");
    const mapped = mapPostgrestError(original, logger, "op");
    expect(mapped.cause).toBe(original);
    expect(mapped.message).not.toContain("secret-detail");
  });
});
