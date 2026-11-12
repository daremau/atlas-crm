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

export interface ApiConfig {
  readonly nodeEnv: NodeEnv;
  readonly port: number;
  readonly logLevel: LogLevel;
  /** Browser origin allowed by CORS (enforced from CRM-057). */
  readonly webOrigin: string;
  readonly redisUrl: string;
  /** OTLP/HTTP endpoint for traces (CRM-063). Omitted: spans are created but dropped. */
  readonly otelExporterEndpoint?: string;
  /** Prometheus scrape port for OTel metrics (CRM-064). Omitted: no listener is started. */
  readonly metricsPort?: number;
  readonly supabase: {
    readonly url: string;
    readonly publishableKey: string;
    /** First API service-role use: the outbox dispatcher (CRM-035, D-009). Nothing else may. */
    readonly serviceRoleKey: string;
  };
}

/** Environment variables read by the API, keyed by variable name. */
export const apiConfigSchema = z
  .object({
    NODE_ENV: nodeEnvSchema,
    API_PORT: portSchema.default(4000),
    LOG_LEVEL: logLevelSchema,
    WEB_ORIGIN: httpUrlSchema.default("http://localhost:3000"),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
    METRICS_PORT: portSchema.optional(),
    SUPABASE_URL: httpUrlSchema,
    SUPABASE_PUBLISHABLE_KEY: nonEmptySecretSchema,
    SUPABASE_SERVICE_ROLE_KEY: nonEmptySecretSchema,
  })
  .transform((env): ApiConfig =>
    Object.freeze({
      nodeEnv: env.NODE_ENV,
      port: env.API_PORT,
      logLevel: env.LOG_LEVEL,
      webOrigin: env.WEB_ORIGIN,
      redisUrl: env.REDIS_URL,
      ...(env.OTEL_EXPORTER_OTLP_ENDPOINT === undefined
        ? {}
        : { otelExporterEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT }),
      ...(env.METRICS_PORT === undefined ? {} : { metricsPort: env.METRICS_PORT }),
      supabase: Object.freeze({
        url: env.SUPABASE_URL,
        publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
        serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
      }),
    }),
  );

/** Loads and validates the API configuration. Throws `ConfigError` listing every problem. */
export function loadApiConfig(env: EnvSource = process.env): ApiConfig {
  return parseEnv(apiConfigSchema, env, "API");
}
