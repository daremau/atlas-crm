import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "@atlas/logger";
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
