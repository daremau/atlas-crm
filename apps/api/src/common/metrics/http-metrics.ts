import type { NextFunction, Request, Response } from "express";
import { createMetrics } from "@atlas/tracing";
import type { AtlasMetrics } from "@atlas/tracing";

const defaultMetrics = createMetrics();

/**
 * Records OTel HTTP metrics (CRM-064, D-105): request count, handler duration and the 5xx
 * subset, labeled by method and route template. Registered right after `requestIdMiddleware`
 * so every response is observed, including 404s and errors raised downstream.
 *
 * `route` is the Express template (`req.route.path`), never concrete ids; Nest's wildcard
 * 404 handler surfaces as the constant `"*path"`, and requests that match no route at all
 * record `"unmatched"`. An explicit meter keeps unit tests hermetic; the
 * default singleton delegates to the process provider once `initTracing` boots it.
 */
export function httpMetricsMiddleware(metrics: AtlasMetrics = defaultMetrics) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = Date.now();
    res.on("finish", () => {
      // `route` is typed loosely across Express versions, so narrow it explicitly.
      const raw: unknown = (req as { route?: { path?: unknown } }).route?.path;
      const route = typeof raw === "string" ? raw : "unmatched";
      const attributes = { method: req.method, route, status_code: res.statusCode };
      metrics.httpRequests.add(1, attributes);
      metrics.httpDuration.record(Date.now() - startedAt, { method: req.method, route });
      if (res.statusCode >= 500) {
        metrics.httpErrors.add(1, attributes);
      }
    });
    next();
  };
}
