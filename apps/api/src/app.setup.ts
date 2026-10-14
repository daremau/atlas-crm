import { RequestMethod } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Logger } from "nestjs-pino";
import { requestIdMiddleware } from "./common/request-id/request-id.js";

/** HTTP-level setup shared by `main.ts` and the tests, so tests exercise the real pipeline. */
export function configureApp(app: INestApplication): void {
  // First middleware: every response, including 404s, carries X-Request-ID.
  app.use(requestIdMiddleware);
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix("api/v1", {
    exclude: [{ path: "health/live", method: RequestMethod.GET }],
  });
}
