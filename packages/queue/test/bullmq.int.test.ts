import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import type { Job } from "bullmq";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { JobEnvelope } from "@atlas/contracts";
import { BullMQJobQueue } from "../src/bullmq-queue.js";
import { PermanentError } from "../src/index.js";

// Adapter integration against local Redis (`pnpm infra:start`). Fails loudly without one: no
// skips, no fakes. Queue names are shared Redis state, so the suite obliterates its queue first.
const REDIS_URL = process.env["REDIS_URL"] ?? "redis://localhost:6379";

// This suite shares Redis with the API and worker suites (turbo runs them in parallel), so
// every queue here lives under an isolated BullMQ prefix: no suite can steal another's jobs.
const PREFIX = "q38";

function testConnection(): Redis {
  return new Redis(REDIS_URL, {
    maxRetriesPerRequest: null,
    // Fail fast instead of reconnecting forever: a missing Redis must fail the suite, not hang it.
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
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

let adapter: BullMQJobQueue;
let control: Queue;
const received: Job<JobEnvelope>[] = [];

beforeAll(async () => {
  control = new Queue("domain-events", { connection: testConnection(), prefix: PREFIX });
  await control.obliterate({ force: true });
  const janitor = new Queue("imports", { connection: testConnection(), prefix: PREFIX });
  await janitor.obliterate({ force: true });
  await janitor.close();
  const workerConnection = testConnection();
  const worker = new Worker<JobEnvelope>(
    "domain-events",
    (job) => {
      received.push(job);
      return Promise.resolve();
    },
    { connection: workerConnection, prefix: PREFIX },
  );
  await worker.waitUntilReady();
  adapter = new BullMQJobQueue({ redisUrl: REDIS_URL, prefix: PREFIX });
}, 30_000);

afterAll(async () => {
  await adapter.close();
  await control.close();
});

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    if (predicate()) return;
    if (Date.now() > deadline) throw new Error("timed out waiting for the job");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe("BullMQJobQueue against Redis", () => {
  it("delivers the envelope intact with default attempts and exponential backoff", async () => {
    const body = envelope();
    await adapter.publish("domain-events", body);
    await waitFor(() => received.some((job) => job.data.jobId === body.jobId));
    const job = received.find((j) => j.data.jobId === body.jobId);
    expect(job?.name).toBe("deal.stage_changed");
    expect(job?.data).toEqual(body);
    expect(job?.opts.attempts).toBe(5);
    expect(job?.opts.backoff).toMatchObject({ type: "exponential", delay: 1000 });
  });

  it("honours a per-job attempts override", async () => {
    const body = envelope();
    await adapter.publish("domain-events", body, { attempts: 1 });
    await waitFor(() => received.some((job) => job.data.jobId === body.jobId));
    expect(received.find((j) => j.data.jobId === body.jobId)?.opts.attempts).toBe(1);
  });

  it("dedupes a re-added pending jobId instead of queueing twice", async () => {
    // No worker drains `imports` in this suite, so both publishes stay pending: the same jobId
    // must still occupy exactly one slot.
    const imports = new Queue("imports", { connection: testConnection(), prefix: PREFIX });
    try {
      await imports.obliterate({ force: true });
      const body = envelope();
      await adapter.publish("imports", body);
      await adapter.publish("imports", body);
      const counts = await imports.getJobCounts("waiting", "delayed", "active");
      const pending = (counts["waiting"] ?? 0) + (counts["delayed"] ?? 0) + (counts["active"] ?? 0);
      expect(pending).toBe(1);
    } finally {
      await imports.close();
    }
  });

  it("consumes deliveries through the interface and retries handler failures", async () => {
    const seen: string[] = [];
    const janitor = new Queue("maintenance", { connection: testConnection(), prefix: PREFIX });
    await janitor.obliterate({ force: true });
    await janitor.close();
    const consumer = await adapter.consume("maintenance", (body) => {
      seen.push(body.jobId);
      if (seen.length === 1) throw new Error("first attempt fails");
      return Promise.resolve();
    });
    try {
      const body = envelope();
      await adapter.publish("maintenance", body);
      await waitFor(() => seen.filter((id) => id === body.jobId).length === 2);
    } finally {
      await consumer.close();
    }
  });

  it("fails PermanentError deliveries without consuming retries", async () => {
    const calls: string[] = [];
    const janitor = new Queue("maintenance", { connection: testConnection(), prefix: PREFIX });
    await janitor.obliterate({ force: true });
    await janitor.close();
    const consumer = await adapter.consume("maintenance", (body) => {
      calls.push(body.jobId);
      throw new PermanentError("never retryable");
    });
    const raw = new Queue("maintenance", { connection: testConnection(), prefix: PREFIX });
    try {
      const body = envelope();
      await adapter.publish("maintenance", body, { attempts: 5 });
      const job = await raw.getJob(body.jobId);
      const deadline = Date.now() + 10_000;
      for (;;) {
        if ((await job?.getState()) === "failed") break;
        if (Date.now() > deadline) throw new Error("timed out waiting for the failed job");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      // One attempt only: past the first backoff window there is still exactly one call.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(calls.filter((id) => id === body.jobId)).toHaveLength(1);
    } finally {
      await consumer.close();
      await raw.close();
    }
  });

  it("fails corrupt envelopes without retrying them", async () => {
    const calls: unknown[] = [];
    const consumer = await adapter.consume("maintenance", (body) => {
      calls.push(body);
      return Promise.resolve();
    });
    const raw = new Queue("maintenance", { connection: testConnection(), prefix: PREFIX });
    try {
      const job = await raw.add(
        "garbage",
        { nope: "not-an-envelope" },
        { jobId: randomUUID(), attempts: 3, removeOnComplete: 1, removeOnFail: 10 },
      );
      const deadline = Date.now() + 10_000;
      for (;;) {
        if (calls.length > 0) break;
        if ((await job.getState()) === "failed") break;
        if (Date.now() > deadline) throw new Error("timed out waiting for the corrupt job");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      // The handler never saw it: validation rejected the delivery before dispatch.
      expect(calls).toEqual([]);
      const failed = await raw.getFailed();
      expect(failed.some((j) => j.id === job.id)).toBe(true);
    } finally {
      await consumer.close();
      await raw.close();
    }
  });
});
