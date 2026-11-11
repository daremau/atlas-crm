import type { IncomingMessage, ServerResponse } from "node:http";
import type { Request } from "express";
import type { DestinationStream } from "pino";
import type { Options } from "pino-http";
import type { ApiConfig } from "@atlas/config";
import { getRequestId } from "../request-id/request-id.js";
import { createLogger } from "@atlas/logger";

/**
 * Per-request logging. The request serializer deliberately logs only `{ id, method, url }` and
 * the response only `{ statusCode }`, so headers (Authorization, Cookie) never reach a log line.
 * The redaction paths in `@atlas/logger` stay on as defence in depth.
 */
export function createHttpLoggerOptions(
  config: ApiConfig,
  destination?: DestinationStream,
): Options {
  const logger = createLogger({
    level: config.logLevel,
    name: "atlas-api",
    // Pretty single-line logs for local dev; JSON in production and plain JSON under tests
    // (a destination is always injected there). See @atlas/logger.
    pretty: destination === undefined && config.nodeEnv !== "production",
    ...(destination === undefined ? {} : { destination }),
  });
  return {
    logger,
    genReqId: (req: IncomingMessage) => getRequestId(req),
    // pino-http calls this twice: when the request starts (bindings for every log line written
    // while handling it) and again when the response finishes. Splitting the keys avoids a
    // duplicate `requestId` in the completion line; `userId` is only known after the auth guard.
    customProps: (req: IncomingMessage, res: ServerResponse) => {
      if (!res.headersSent) {
        return { requestId: getRequestId(req) };
      }
      const userId = (req as Request).user?.id;
      return userId === undefined ? {} : { userId };
    },
    serializers: {
      req: (req: { id?: unknown; method?: string; url?: string }) => ({
        id: req.id,
        method: req.method,
        url: req.url,
      }),
      res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
    },
    autoLogging: {
      ignore: (req: IncomingMessage) => (req as Request).originalUrl === "/health/live",
    },
  };
}
