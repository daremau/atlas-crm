import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { metrics } from "@opentelemetry/api";
import { PrometheusExporter } from "@opentelemetry/exporter-prometheus";
import { describe, expect, it } from "vitest";
import { createMetrics, observeOutboxUnpublished } from "./metrics.js";

interface CollectedPoint {
  value: number;
  attributes: Record<string, unknown>;
}

function pointValue(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "object" && value !== null && "sum" in value) {
    return typeof value.sum === "number" ? value.sum : 0;
  }
  return 0;
}

/** Flushes the reader into the exporter and returns datapoints by instrument name. */
async function collect(
  reader: PeriodicExportingMetricReader,
  exporter: InMemoryMetricExporter,
): Promise<Map<string, CollectedPoint[]>> {
  await reader.forceFlush();
  const out = new Map<string, CollectedPoint[]>();
  for (const batch of exporter.getMetrics()) {
    for (const metric of batch.scopeMetrics.flatMap((scope) => scope.metrics)) {
      const points = metric.dataPoints.map((point) => ({
        value: pointValue(point.value),
        attributes: point.attributes,
      }));
      out.set(metric.descriptor.name, [...(out.get(metric.descriptor.name) ?? []), ...points]);
    }
  }
  return out;
}

function sum(points: CollectedPoint[] | undefined): number {
  return (points ?? []).reduce((total, point) => total + point.value, 0);
}

describe("createMetrics", () => {
  it("records counters and histograms against an explicit meter", async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    try {
      const m = createMetrics(provider.getMeter("test"));
      m.httpRequests.add(2, { method: "POST", route: "/deals", status_code: 200 });
      m.httpErrors.add(1, { method: "POST", route: "/deals", status_code: 500 });
      m.httpDuration.record(51, { method: "POST", route: "/deals" });
      m.jobsStarted.add(1, { queue: "domain-events", type: "deal.stage_changed" });
      m.jobsCompleted.add(1, { queue: "domain-events", type: "deal.stage_changed" });
      m.jobsFailed.add(1, { queue: "imports", type: "import.contacts" });
      m.jobDuration.record(120, { queue: "imports", type: "import.contacts" });
      m.importRows.add(490, { outcome: "inserted" });
      m.importRows.add(10, { outcome: "rejected" });
      m.outboxPublished.add(3, {});
      m.outboxFailed.add(1, {});
      m.automationExecutions.add(2, { outcome: "executed" });
      m.automationExecutions.add(1, { outcome: "failed" });

      const collected = await collect(reader, exporter);
      expect(sum(collected.get("http.requests"))).toBe(2);
      expect(sum(collected.get("http.request.errors"))).toBe(1);
      expect(sum(collected.get("http.request.duration"))).toBe(51);
      expect(sum(collected.get("worker.jobs.started"))).toBe(1);
      expect(sum(collected.get("worker.jobs.completed"))).toBe(1);
      expect(sum(collected.get("worker.jobs.failed"))).toBe(1);
      expect(sum(collected.get("worker.job.duration"))).toBe(120);
      expect(sum(collected.get("worker.import.rows"))).toBe(500);
      expect(sum(collected.get("outbox.dispatch.published"))).toBe(3);
      expect(sum(collected.get("outbox.dispatch.failed"))).toBe(1);
      expect(sum(collected.get("automation.executions"))).toBe(3);
      expect(collected.get("worker.import.rows")).toMatchObject([
        { attributes: { outcome: "inserted" } },
        { attributes: { outcome: "rejected" } },
      ]);
    } finally {
      await provider.shutdown();
    }
  });

  it("observes the unpublished backlog and never lets a failing count break collection", async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    try {
      const meter = provider.getMeter("test-gauge");
      const gauge = observeOutboxUnpublished(meter, () => Promise.resolve(7));
      expect(gauge).toBeDefined();
      const collected = await collect(reader, exporter);
      expect(sum(collected.get("outbox.unpublished"))).toBe(7);

      // A dead database must not break telemetry: the callback swallows, flush resolves.
      observeOutboxUnpublished(meter, () => Promise.reject(new Error("db down")));
      await expect(reader.forceFlush()).resolves.toBeUndefined();
    } finally {
      await provider.shutdown();
    }
  });

  it("records through a singleton created before the provider is registered", async () => {
    // Production shape: module singletons are created at import time, before `initTracing`.
    const singleton = createMetrics();
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    expect(metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }))).toBe(true);
    try {
      singleton.httpRequests.add(1, { method: "GET", route: "/late", status_code: 200 });
      const collected = await collect(reader, exporter);
      expect(sum(collected.get("http.requests"))).toBe(1);
    } finally {
      metrics.disable();
    }
  });

  it("serves a Prometheus scrape endpoint on the configured port", async () => {
    const exporter = new PrometheusExporter({ port: 19876 });
    const provider = new MeterProvider({ readers: [exporter] });
    try {
      const m = createMetrics(provider.getMeter("test-prom"));
      m.httpRequests.add(1, { method: "GET", route: "/health/live", status_code: 200 });
      const res = await fetch("http://localhost:19876/metrics");
      expect(res.status).toBe(200);
      const body = await res.text();
      expect(body).toMatch(/http_requests_total\{[^}]*route="\/health\/live"[^}]*\} 1/);
    } finally {
      await provider.shutdown();
    }
  });
});
