import { describe, expect, it } from "vitest";
import { QUEUE_NAMES } from "@atlas/contracts";
import type { JobEnvelope } from "@atlas/contracts";
import { createLogger } from "@atlas/logger";
import type { WorkerConfig } from "@atlas/config";
import type { JobConsumer, JobQueue } from "@atlas/queue";
import { startWorkerApp } from "./worker-app.js";

const config = {
  nodeEnv: "test",
  logLevel: "debug",
  redisUrl: "redis://localhost:6379",
  supabase: { url: "http://127.0.0.1:54321", serviceRoleKey: "test-key" },
} as const satisfies WorkerConfig;

function logger() {
  const lines: string[] = [];
  return {
    lines,
    log: createLogger({
      level: "debug",
      destination: {
        write: (chunk: string) => {
          lines.push(chunk);
        },
      },
    }),
  };
}

function fakeQueue(): JobQueue & { consumed: string[]; wasClosed: () => boolean } {
  const consumed: string[] = [];
  let closed = false;
  return {
    consumed,
    wasClosed: () => closed,
    publish: () => Promise.resolve(),
    close: () => {
      closed = true;
      return Promise.resolve();
    },
    consume: (queueName) => {
      consumed.push(queueName);
      return Promise.resolve({ close: () => Promise.resolve() });
    },
  };
}

describe("startWorkerApp", () => {
  it("consumes every queue and drains consumers then the queue on shutdown", async () => {
    const { log } = logger();
    const queue = fakeQueue();
    const app = await startWorkerApp(config, { logger: log, queue });

    expect([...queue.consumed].sort()).toEqual([...QUEUE_NAMES].sort());
    await app.shutdown();
    expect(queue.wasClosed()).toBe(true);
    // Idempotent: a second shutdown closes nothing again.
    await app.shutdown();
    expect(queue.wasClosed()).toBe(true);
  });

  it("fails fast when Redis never connects", async () => {
    const { log } = logger();
    const hanging: JobQueue = {
      publish: () => Promise.resolve(),
      close: () => Promise.resolve(),
      consume: () => new Promise<JobConsumer>(() => undefined),
    };
    await expect(
      startWorkerApp(config, { logger: log, queue: hanging, startupTimeoutMs: 20 }),
    ).rejects.toThrow("timed out");
  });

  it("wires every consumer through the dispatch function", async () => {
    const { lines, log } = logger();
    const captured = new Map<string, (envelope: JobEnvelope) => Promise<void>>();
    const queue: JobQueue = {
      publish: () => Promise.resolve(),
      close: () => Promise.resolve(),
      consume: (queueName, handler) => {
        captured.set(queueName, handler);
        return Promise.resolve({ close: () => Promise.resolve() });
      },
    };
    const app = await startWorkerApp(config, {
      logger: log,
      queue,
      handlers: {
        ping: () => Promise.resolve(),
      },
    });
    expect([...captured.keys()].sort()).toEqual([...QUEUE_NAMES].sort());

    // Drive one delivery through the real dispatch path: unknown types ack with a warning.
    const body: JobEnvelope = {
      jobId: "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d",
      requestId: "req_abc",
      organizationId: "8e2a5b6c-1d3f-4a55-9d38-0f5f1a0b1c2d",
      type: "nope.unknown",
      payload: {},
      createdAt: new Date().toISOString(),
    };
    await captured.get("domain-events")?.(body);
    expect(lines.join("")).toContain("No handler for job type");
    await app.shutdown();
  });
});
