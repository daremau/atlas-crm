import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { createClient } from "@supabase/supabase-js";
import { Redis } from "ioredis";
import type { ApiConfig } from "@atlas/config";
import { API_CONFIG } from "../config/config.tokens.js";
import { Inject } from "@nestjs/common";

export type DependencyStatus = "up" | "down";

export interface DependencyCheck {
  status: DependencyStatus;
  latencyMs: number;
}

export interface ReadinessResult {
  status: "ok" | "unavailable";
  checks: {
    postgres: DependencyCheck;
    redis: DependencyCheck;
  };
}

/** Default per-dependency budget: fail fast rather than hang the probe (CRM-065). */
export const READINESS_TIMEOUT_MS = 2000;

async function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timed out after ${String(timeoutMs)}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Readiness probes (CRM-065, D-106): Postgres (via PostgREST) and Redis, checked in parallel
 * with a bounded budget. Any answer from PostgREST — rows or an RLS-empty set — is up; only a
 * thrown error or timeout is down. Error details stay in server logs, never in the response.
 */
@Injectable()
export class HealthService {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    private readonly logger: PinoLogger,
  ) {}

  async checkReady(timeoutMs: number = READINESS_TIMEOUT_MS): Promise<ReadinessResult> {
    const [postgres, redis] = await Promise.all([
      this.checkPostgres(timeoutMs),
      this.checkRedis(timeoutMs),
    ]);
    return {
      status: postgres.status === "up" && redis.status === "up" ? "ok" : "unavailable",
      checks: { postgres, redis },
    };
  }

  private async checkPostgres(timeoutMs: number): Promise<DependencyCheck> {
    const startedAt = Date.now();
    try {
      // Anon key, no session: RLS denies the rows but PostgREST still answers — reachability
      // is what readiness asserts, not data access. Likewise a 401 (bad key) proves the
      // gateway is up; only 5xx (PostgREST itself unhealthy, e.g. DB unreachable) or a
      // thrown error (no answer at all) is down. Auth failures surface on real routes.
      const supabase = createClient(this.config.supabase.url, this.config.supabase.publishableKey);
      const probe = (async () => {
        const res = await supabase
          .from("organizations")
          .select("id", { head: true, count: "exact" })
          .abortSignal(AbortSignal.timeout(timeoutMs));
        const httpStatus = (res as { status?: unknown }).status;
        if (typeof httpStatus === "number" && httpStatus >= 500) {
          throw new Error(`PostgREST answered ${String(httpStatus)}`);
        }
      })();
      await withTimeout(probe, timeoutMs);
      return { status: "up", latencyMs: Date.now() - startedAt };
    } catch (error) {
      this.logger.warn(
        { operation: "health.postgres", err: error },
        "Postgres readiness check failed",
      );
      return { status: "down", latencyMs: Date.now() - startedAt };
    }
  }

  private async checkRedis(timeoutMs: number): Promise<DependencyCheck> {
    const startedAt = Date.now();
    // Short-lived on purpose: the queue owns the long-lived connection (CRM-036); readiness
    // only needs a PING. The offline queue stays enabled so the ping waits for the initial
    // connect; the timeout race below still bounds the check, and the no-op error listener
    // keeps a refused connection from crashing the process.
    const redis = new Redis(this.config.redisUrl, { maxRetriesPerRequest: 1 });
    redis.on("error", () => {
      // Swallowed by design (see comment above).
    });
    try {
      await withTimeout(redis.ping(), timeoutMs);
      return { status: "up", latencyMs: Date.now() - startedAt };
    } catch (error) {
      this.logger.warn({ operation: "health.redis", err: error }, "Redis readiness check failed");
      return { status: "down", latencyMs: Date.now() - startedAt };
    } finally {
      redis.disconnect();
    }
  }
}
