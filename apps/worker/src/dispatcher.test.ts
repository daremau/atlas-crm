import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { createLogger } from "@atlas/logger";
import { createMetrics } from "@atlas/tracing";
import type { JobEnvelope } from "@atlas/contracts";
import { dispatchJob } from "./dispatcher.js";

function capture(): { lines: Record<string, unknown>[]; log: ReturnType<typeof createLogger> } {
  const lines: Record<string, unknown>[] = [];
  const destination = {
    write: (chunk: string) => {
      lines.push(JSON.parse(chunk) as Record<string, unknown>);
    },
  };
  return { lines, log: createLogger({ level: "debug", destination }) };
}

function envelope(overrides: Partial<JobEnvelope> = {}): JobEnvelope {
  return {
    jobId: randomUUID(),
    requestId: `req_${randomUUID().replaceAll("-", "")}`,
    organizationId: randomUUID(),
    type: "deal.stage_changed",
    payload: { dealId: randomUUID() },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("dispatchJob", () => {
  it("routes to the handler by type and logs start and completion with duration", async () => {
    const { lines, log } = capture();
    const body = envelope();
    const handler = vi.fn(() => Promise.resolve());
    await dispatchJob({ "deal.stage_changed": handler }, log, "domain-events", body);

    expect(handler).toHaveBeenCalledExactlyOnceWith(body);
    const started = lines.find((line) => line["msg"] === "Job started");
    const completed = lines.find((line) => line["msg"] === "Job completed");
    expect(started).toMatchObject({
      operation: "worker.job",
      queue: "domain-events",
      jobId: body.jobId,
      requestId: body.requestId,
      organizationId: body.organizationId,
      type: "deal.stage_changed",
    });
    expect(typeof completed?.["durationMs"]).toBe("number");
    expect(completed).toMatchObject({ jobId: body.jobId, requestId: body.requestId });
  });

  it("acknowledges unknown types with a warning and never calls a handler", async () => {
    const { lines, log } = capture();
    const handler = vi.fn(() => Promise.resolve());
    await expect(
      dispatchJob(
        { "deal.stage_changed": handler },
        log,
        "domain-events",
        envelope({ type: "nope.unknown" }),
      ),
    ).resolves.toBeUndefined();
    expect(handler).not.toHaveBeenCalled();
    expect(
      lines.some(
        (line) => line["level"] === 40 && String(line["msg"]).includes("No handler for job type"),
      ),
    ).toBe(true);
  });

  it("logs the failure with duration and rethrows so the queue retries", async () => {
    const { lines, log } = capture();
    const body = envelope();
    const failure = new Error("downstream exploded");
    await expect(
      dispatchJob(
        {
          "deal.stage_changed": () => Promise.reject(failure),
        },
        log,
        "domain-events",
        body,
      ),
    ).rejects.toBe(failure);
    const failed = lines.find((line) => line["msg"] === "Job failed");
    expect(failed).toMatchObject({ jobId: body.jobId, requestId: body.requestId });
    expect(typeof failed?.["durationMs"]).toBe("number");
  });

  it("records started/completed/duration on success and started/failed/duration on error", async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    try {
      const jobMetrics = createMetrics(provider.getMeter("test-dispatch"));
      const { log } = capture();
      const okHandler = vi.fn(() => Promise.resolve());
      await dispatchJob(
        { "deal.stage_changed": okHandler },
        log,
        "domain-events",
        envelope(),
        jobMetrics,
      );
      const failing = new Error("boom");
      await expect(
        dispatchJob(
          { "import.contacts": () => Promise.reject(failing) },
          log,
          "imports",
          envelope({ type: "import.contacts" }),
          jobMetrics,
        ),
      ).rejects.toBe(failing);
      await reader.forceFlush();
      const sums = new Map<string, number>();
      for (const batch of exporter.getMetrics()) {
        for (const scope of batch.scopeMetrics) {
          for (const metric of scope.metrics) {
            for (const point of metric.dataPoints) {
              const value = typeof point.value === "number" ? point.value : 0;
              sums.set(metric.descriptor.name, (sums.get(metric.descriptor.name) ?? 0) + value);
            }
          }
        }
      }
      expect(sums.get("worker.jobs.started")).toBe(2);
      expect(sums.get("worker.jobs.completed")).toBe(1);
      expect(sums.get("worker.jobs.failed")).toBe(1);
      expect(sums.get("worker.job.duration")).toBeGreaterThanOrEqual(0);
    } finally {
      await provider.shutdown();
    }
  });

  it("dispatches envelopes with and without a traceparent under the Noop SDK", async () => {
    const { log } = capture();
    const handler = vi.fn(() => Promise.resolve());
    const traced = envelope({
      traceparent: "00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01",
    });
    await expect(
      dispatchJob({ "deal.stage_changed": handler }, log, "domain-events", traced),
    ).resolves.toBeUndefined();
    expect(handler).toHaveBeenCalledExactlyOnceWith(traced);
    const corrupt = envelope({ traceparent: "not-a-traceparent" });
    await expect(
      dispatchJob({ "deal.stage_changed": handler }, log, "domain-events", corrupt),
    ).resolves.toBeUndefined();
    expect(handler).toHaveBeenCalledTimes(2);
  });
});
