import { describe, expect, it } from "vitest";
import type { PinoLogger } from "nestjs-pino";
import { testConfig } from "../../test/support/test-app.js";
import { RateLimitService } from "./rate-limit.service.js";

/** Fail-open without Redis: a dead port must allow, never hang or throw (CRM-056, D-097). */
describe("RateLimitService without Redis", () => {
  it("allows every check and disconnects cleanly", async () => {
    const logger = { warn: () => undefined } as unknown as PinoLogger;
    const service = new RateLimitService(
      { ...testConfig, redisUrl: "redis://localhost:1" },
      logger,
    );
    await expect(service.check("rl:test:dead", { limit: 1, windowSec: 60 })).resolves.toEqual({
      allowed: true,
      retryAfterSec: 0,
    });
    service.onModuleDestroy();
  }, 15_000);
});
