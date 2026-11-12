import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEnvFileIfPresent, loadWorkerConfig } from "@atlas/config";
import type { WorkerConfig } from "@atlas/config";
import { createLogger } from "@atlas/logger";
import type { Logger } from "@atlas/logger";
import type { JobEnvelope } from "@atlas/contracts";
import { BullMQJobQueue } from "@atlas/queue";
import { startWorkerApp } from "../src/worker-app.js";
import type { WorkerApp } from "../src/worker-app.js";

// Transient-failure retry through the real worker app against local Redis
// (`pnpm infra:start`): a handler that throws once is redelivered by BullMQ and then
// succeeds — the positive counterpart to the permanent-failure test in
// domain-events.int.test.ts (which must never retry). Isolated BullMQ prefix so parallel
// suites never see each other's jobs.
const REDIS_URL = process.env["REDIS_URL"] ?? "redis://localhost:6379";
const PREFIX = "w70";

function testConnection(): Redis {
  return new Redis(REDIS_URL, {
    maxRetriesPerRequest: null,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
}

function memoryLogger(): { logger: Logger; lines: () => Record<string, unknown>[] } {
  const raw: string[] = [];
  const logger = createLogger({
    level: "debug",
    name: "worker-retry-int",
    destination: {
      write: (chunk: string) => {
        raw.push(chunk);
      },
    },
  });
  return {
    logger,
    lines: () => raw.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (predicate()) return;
    if (Date.now() > deadline) throw new Error("timed out waiting for the condition");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

let config: WorkerConfig;
let control: Queue;
let publisher: BullMQJobQueue;

beforeAll(async () => {
  loadEnvFileIfPresent();
  config = loadWorkerConfig();
  control = new Queue("domain-events", { connection: testConnection(), prefix: PREFIX });
  await control.obliterate({ force: true });
  publisher = new BullMQJobQueue({ redisUrl: REDIS_URL, prefix: PREFIX });
}, 30_000);

afterAll(async () => {
  await publisher.close();
  await control.close();
});

describe("transient failures retry then succeed", () => {
  it("redelivers a failed job: attemptsMade grows, the handler runs again, the job completes", async () => {
    const { logger, lines } = memoryLogger();
    let invocations = 0;
    const app: WorkerApp = await startWorkerApp(config, {
      queue: new BullMQJobQueue({ redisUrl: REDIS_URL, prefix: PREFIX }),
      logger,
      handlers: {
        "test.flaky": (envelope: JobEnvelope) => {
          invocations += 1;
          if (invocations === 1) {
            expect(envelope.type).toBe("test.flaky");
            throw new Error("transient boom");
          }
          return Promise.resolve();
        },
      },
    });
    try {
      const id = randomUUID();
      const envelope: JobEnvelope = {
        jobId: id,
        requestId: `req_${id.replaceAll("-", "")}`,
        organizationId: randomUUID(),
        type: "test.flaky",
        payload: {},
        createdAt: new Date().toISOString(),
      };
      await publisher.publish("domain-events", envelope);
      // First attempt fails (backoff ~1s), the retry succeeds: the same jobId completes
      // after more than one handler invocation.
      await waitFor(() => invocations >= 2);
      const job = await control.getJob(id);
      const deadline = Date.now() + 30_000;
      for (;;) {
        if ((await job?.getState()) === "completed") break;
        if (Date.now() > deadline) throw new Error("timed out waiting for job completion");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(await job?.getState()).toBe("completed");
      // Exactly one redelivery: the first attempt failed, the second succeeded, and
      // BullMQ stopped there (attemptsMade counts the attempts it ran).
      expect(invocations).toBe(2);
      expect((job?.attemptsMade ?? 0) >= 1).toBe(true);

      const jobLines = lines().filter((line) => line["jobId"] === id);
      expect(jobLines.some((line) => line["msg"] === "Job failed")).toBe(true);
      expect(jobLines.filter((line) => line["msg"] === "Job completed")).toHaveLength(1);
    } finally {
      await app.shutdown();
    }
  }, 60_000);
});
