import { z } from "zod";
import {
  httpUrlSchema,
  logLevelSchema,
  nodeEnvSchema,
  nonEmptySecretSchema,
  portSchema,
} from "./common.js";
import type { LogLevel, NodeEnv } from "./common.js";
import { parseEnv } from "./parse-env.js";
import type { EnvSource } from "./parse-env.js";

export interface WorkerConfig {
  readonly nodeEnv: NodeEnv;
  readonly logLevel: LogLevel;
  readonly redisUrl: string;
  /** OTLP/HTTP endpoint for traces (CRM-063). Omitted: spans are created but dropped. */
  readonly otelExporterEndpoint?: string;
  /** Prometheus scrape port for OTel metrics (CRM-064). Omitted: no listener is started. */
  readonly metricsPort?: number;
  readonly supabase: {
    readonly url: string;
    /** The worker is the documented service-role user (D-009): every query needs an explicit organization_id. */
    readonly serviceRoleKey: string;
  };
}

/** Environment variables read by the worker, keyed by variable name. */
export const workerConfigSchema = z
  .object({
    NODE_ENV: nodeEnvSchema,
    LOG_LEVEL: logLevelSchema,
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
    METRICS_PORT: portSchema.optional(),
    SUPABASE_URL: httpUrlSchema,
    SUPABASE_SERVICE_ROLE_KEY: nonEmptySecretSchema,
  })
  .transform((workerConfig): WorkerConfig =>
    Object.freeze({
      nodeEnv: workerConfig.NODE_ENV,
      logLevel: workerConfig.LOG_LEVEL,
      redisUrl: workerConfig.REDIS_URL,
      ...(workerConfig.OTEL_EXPORTER_OTLP_ENDPOINT === undefined
        ? {}
        : { otelExporterEndpoint: workerConfig.OTEL_EXPORTER_OTLP_ENDPOINT }),
      ...(workerConfig.METRICS_PORT === undefined
        ? {}
        : { metricsPort: workerConfig.METRICS_PORT }),
      supabase: Object.freeze({
        url: workerConfig.SUPABASE_URL,
        serviceRoleKey: workerConfig.SUPABASE_SERVICE_ROLE_KEY,
      }),
    }),
  );

/** Loads and validates the worker configuration. Throws `ConfigError` listing every problem. */
export function loadWorkerConfig(env: EnvSource = process.env): WorkerConfig {
  return parseEnv(workerConfigSchema, env, "worker");
}
