import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { Redis } from "ioredis";
import { PinoLogger } from "nestjs-pino";
import type { ApiConfig } from "@atlas/config";
import { API_CONFIG } from "../config/config.tokens.js";
import type { RateLimitWindow } from "./rate-limit.decorator.js";

export interface RateLimitVerdict {
  allowed: boolean;
  /** Seconds until the window resets (meaningful only when denied). */
  retryAfterSec: number;
}

/**
 * Fixed-window rate limiter on Redis (CRM-056, D-097). One Lua script increments the counter,
 * sets the TTL on first hit and returns both, so concurrent first-hits cannot leak a key
 * without expiry and the check is a single round trip. Keys are per-user-per-route
 * (`rl:<method> <path>:user:<id>`) with an IP fallback for unauthenticated callers.
 *
 * Fail-open by design: any Redis error warns and allows the request. Rate limits are
 * defence-in-depth (auth, validation and RLS gate first); a Redis outage must not take the API
 * down with it.
 */
@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    private readonly logger: PinoLogger,
  ) {
    // Same client shape as the queue adapter: no offline queue (commands fail fast while
    // disconnected, which is exactly the fail-open path) and an error listener, because an
    // unhandled Redis 'error' event crashes the process.
    this.client = new Redis(config.redisUrl, {
      maxRetriesPerRequest: null,
      enableOfflineQueue: false,
    });
    this.client.on("error", (error: unknown) => {
      this.logger.warn(
        { operation: "rate-limit", err: error },
        "Redis unavailable for rate limiting",
      );
    });
  }

  async check(key: string, window: RateLimitWindow): Promise<RateLimitVerdict> {
    try {
      const raw: unknown = await this.client.eval(
        `local count = redis.call('INCR', KEYS[1])
         if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
         return {count, redis.call('TTL', KEYS[1])}`,
        1,
        key,
        String(window.windowSec),
      );
      if (!Array.isArray(raw)) throw new Error("Unexpected rate-limit script result");
      const values: unknown[] = raw;
      const count = values[0];
      const ttl = values[1];
      if (typeof count !== "number" || typeof ttl !== "number") {
        throw new Error("Unexpected rate-limit script result");
      }
      if (count <= window.limit) return { allowed: true, retryAfterSec: 0 };
      return { allowed: false, retryAfterSec: Math.max(ttl, 1) };
    } catch (error) {
      this.logger.warn({ operation: "rate-limit", err: error }, "Allowing request");
      return { allowed: true, retryAfterSec: 0 };
    }
  }

  onModuleDestroy(): void {
    this.client.disconnect();
  }

  /**
   * Resolves once the client is connected; rejects after the timeout. A test helper:
   * production code never waits (fail-open covers the connect window instead), but tests
   * asserting deny behavior must not race the initial connect.
   */
  async ready(timeoutMs = 5000): Promise<void> {
    if (this.client.status === "ready") return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("Rate-limit Redis not ready"));
      }, timeoutMs);
      const done = (): void => {
        clearTimeout(timer);
        resolve();
      };
      if (this.client.status === "ready") {
        done();
        return;
      }
      this.client.once("ready", done);
    });
  }
}
