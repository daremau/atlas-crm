import { RequestMethod } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger } from "nestjs-pino";
import { requestIdMiddleware } from "./common/request-id/request-id.js";

export const JSON_BODY_LIMIT = "100kb";

/** HTTP-level setup shared by `main.ts` and the tests, so tests exercise the real pipeline. */
export function configureApp(app: NestExpressApplication): void {
  // First middleware: every response, including 404s, carries X-Request-ID.
  app.use(requestIdMiddleware);
  // Explicit body size limit. Registering the JSON parser here makes Nest skip its own default
  // one. Parser failures (bad JSON, too large) reach ProblemDetailsFilter, which maps them.
  app.useBodyParser("json", { limit: JSON_BODY_LIMIT });
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix("api/v1", {
    exclude: [{ path: "health/live", method: RequestMethod.GET }],
  });
}
