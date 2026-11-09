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

// Graceful shutdown against local Redis (`pnpm infra:start`): a SIGTERM-equivalent shutdown
// while a job is active must wait for it, never drop it. Queue names are shared Redis state,
// so the suite obliterates its queue first.
const REDIS_URL = process.env["REDIS_URL"] ?? "redis://localhost:6379";

// Isolated BullMQ prefix (CRM-038): turbo runs the API, queue and worker suites in parallel
// and they share Redis — without this, the API drain worker and this app steal each other's jobs.
const PREFIX = "w37";

function testConnection(): Redis {
  return new Redis(REDIS_URL, {
    maxRetriesPerRequest: null,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
}

function memoryLogger(): { logger: Logger; lines: string[] } {
  const lines: string[] = [];
  const logger = createLogger({
    level: "debug",
    name: "worker-int",
    destination: {
      write: (chunk: string) => {
        lines.push(chunk);
      },
    },
  });
  return { logger, lines };
}

function blockingEnvelope(): JobEnvelope {
  const id = randomUUID();
  return {
    jobId: id,
    requestId: `req_${id.replaceAll("-", "")}`,
    organizationId: randomUUID(),
    type: "test.blocking",
    payload: {},
    createdAt: new Date().toISOString(),
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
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

describe("worker graceful shutdown", () => {
  it("SIGTERM during a job waits for it: the job completes, nothing is lost", async () => {
    const { logger, lines } = memoryLogger();
    let started = false;
    let finished = false;
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });

    const app: WorkerApp = await startWorkerApp(config, {
      queue: new BullMQJobQueue({ redisUrl: REDIS_URL, prefix: PREFIX }),
      logger,
      handlers: {
        "test.blocking": () => {
          started = true;
          return gate.then(() => {
            finished = true;
          });
        },
      },
    });

    const body = blockingEnvelope();
    await publisher.publish("domain-events", body);
    await waitFor(() => started);

    // The SIGTERM equivalent: shutdown begins while the job is active and must stay pending
    // until the job finishes.
    let shutdownSettled = false;
    const shuttingDown = app.shutdown().then(() => {
      shutdownSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(shutdownSettled).toBe(false);
    expect(finished).toBe(false);

    releaseGate();
    await shuttingDown;
    expect(finished).toBe(true);

    const job = await control.getJob(body.jobId);
    expect(await job?.getState()).toBe("completed");

    const completed = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((line) => line["msg"] === "Job completed");
    expect(completed).toMatchObject({
      operation: "worker.job",
      queue: "domain-events",
      jobId: body.jobId,
      requestId: body.requestId,
      organizationId: body.organizationId,
      type: "test.blocking",
    });
    expect(typeof completed?.["durationMs"]).toBe("number");
  });
});
