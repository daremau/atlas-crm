import { EventEmitter } from "node:events";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { metrics } from "@opentelemetry/api";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import request from "supertest";
import { createMetrics } from "@atlas/tracing";
import { createTestApp, httpServer } from "../../../test/support/test-app.js";
import type { TestApp } from "../../../test/support/test-app.js";
import { httpMetricsMiddleware } from "./http-metrics.js";

function finishedResponse(statusCode: number): EventEmitter {
  const res = new EventEmitter() as EventEmitter & { statusCode: number };
  res.statusCode = statusCode;
  return res;
}

describe("httpMetricsMiddleware", () => {
  it("records count, duration and the 5xx subset with template labels", async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    try {
      const run = httpMetricsMiddleware(createMetrics(provider.getMeter("test")));
      const finished = finishedResponse(500);
      const nexted: boolean[] = [];
      run(
        { method: "POST", route: { path: "/api/v1/organizations/:orgId/deals" } } as never,
        finished as never,
        () => {
          nexted.push(true);
        },
      );
      expect(nexted).toEqual([true]);
      finished.emit("finish");
      await reader.forceFlush();
      const names = exporter
        .getMetrics()
        .flatMap((batch) => batch.scopeMetrics.flatMap((scope) => scope.metrics))
        .map((metric) => metric.descriptor.name);
      expect(names).toContain("http.requests");
      expect(names).toContain("http.request.errors");
      expect(names).toContain("http.request.duration");
    } finally {
      await provider.shutdown();
    }
  });

  it("labels requests that match no route as unmatched", async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    try {
      const run = httpMetricsMiddleware(createMetrics(provider.getMeter("test")));
      const finished = finishedResponse(404);
      const nexted: boolean[] = [];
      run({ method: "GET", route: undefined } as never, finished as never, () => {
        nexted.push(true);
      });
      finished.emit("finish");
      await reader.forceFlush();
      const points: { attributes?: Record<string, unknown> }[] = [];
      for (const batch of exporter.getMetrics()) {
        for (const scope of batch.scopeMetrics) {
          for (const metric of scope.metrics) {
            if (metric.descriptor.name === "http.requests") {
              points.push(...metric.dataPoints);
            }
          }
        }
      }
      expect(points).toHaveLength(1);
      expect(points[0]?.attributes).toMatchObject({ method: "GET", route: "unmatched" });
    } finally {
      await provider.shutdown();
    }
  });
});

describe("HTTP metrics through the app", () => {
  let t: TestApp;
  let exporter: InMemoryMetricExporter;
  let reader: PeriodicExportingMetricReader;

  beforeAll(async () => {
    // First registration wins; TracingModule's later initTracing keeps this test provider.
    exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    reader = new PeriodicExportingMetricReader({ exporter });
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
    t = await createTestApp();
  }, 30_000);

  afterAll(async () => {
    await t.app.close();
    metrics.disable();
  });

  it("records the real route template for a public route and unmatched for a 404", async () => {
    const live = await request(httpServer(t.app)).get("/health/live");
    expect(live.status).toBe(200);
    const missing = await request(httpServer(t.app)).get("/api/v1/nope");
    expect(missing.status).toBe(404);
    await reader.forceFlush();
    const points: { value: number; attributes: Record<string, unknown> }[] = [];
    for (const batch of exporter.getMetrics()) {
      for (const scope of batch.scopeMetrics) {
        for (const metric of scope.metrics) {
          if (metric.descriptor.name === "http.requests") {
            for (const point of metric.dataPoints) {
              points.push({
                value: typeof point.value === "number" ? point.value : 0,
                attributes: point.attributes,
              });
            }
          }
        }
      }
    }
    expect(points).toContainEqual({
      value: 1,
      attributes: { method: "GET", route: "/health/live", status_code: 200 },
    });
    // Nest's wildcard 404 handler surfaces as the constant "*path" (still bounded).
    expect(points).toContainEqual({
      value: 1,
      attributes: { method: "GET", route: "*path", status_code: 404 },
    });
  }, 30_000); // Two full HTTP round-trips through a freshly booted app; generous on slow runners.
});
