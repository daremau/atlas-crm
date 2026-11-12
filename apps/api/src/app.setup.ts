import { RequestMethod } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import type { ApiConfig } from "@atlas/config";
import { API_CONFIG } from "./config/config.tokens.js";
import { requestIdMiddleware } from "./common/request-id/request-id.js";
import { httpMetricsMiddleware } from "./common/metrics/http-metrics.js";

export const JSON_BODY_LIMIT = "100kb";

/** HTTP-level setup shared by `main.ts` and the tests, so tests exercise the real pipeline. */
export function configureApp(app: NestExpressApplication): void {
  // First middleware: every response, including 404s, carries X-Request-ID.
  app.use(requestIdMiddleware);
  // Second: OTel HTTP metrics observe every response through the same pipeline.
  app.use(httpMetricsMiddleware());
  // Security headers at helmet defaults, minus CSP: a JSON API serves no documents, so a policy
  // would only add noise (web documents get theirs in next.config.ts, CRM-057).
  app.use(helmet({ contentSecurityPolicy: false }));
  // Strict CORS allow-list from config (CRM-057): the browser app origin only, no credentials
  // (Bearer tokens, no cookies). Read from the injected config so tests exercise this for real.
  const config = app.get<ApiConfig>(API_CONFIG);
  app.enableCors({
    origin: [config.webOrigin],
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-ID"],
    exposedHeaders: ["X-Request-ID", "Retry-After"],
    credentials: false,
    maxAge: 600,
  });
  // Explicit body size limit. Registering the JSON parser here makes Nest skip its own default
  // one. Parser failures (bad JSON, too large) reach ProblemDetailsFilter, which maps them.
  app.useBodyParser("json", { limit: JSON_BODY_LIMIT });
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix("api/v1", {
    exclude: [
      { path: "health/live", method: RequestMethod.GET },
      { path: "health/ready", method: RequestMethod.GET },
    ],
  });
}
