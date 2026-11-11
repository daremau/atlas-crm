import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEnvFileIfPresent, loadWorkerConfig } from "@atlas/config";
import type { WorkerConfig } from "@atlas/config";
import { createLogger } from "@atlas/logger";
import type { Logger } from "@atlas/logger";
import type { JobEnvelope } from "@atlas/contracts";
import { outboxRowToEnvelope } from "@atlas/contracts";
import { BullMQJobQueue } from "@atlas/queue";
import { cleanupTestUsers, createTestOrg, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestOrg, TestUser } from "@atlas/testing";
import { startWorkerApp } from "../src/worker-app.js";
import type { WorkerApp } from "../src/worker-app.js";
import { EventDeliveryRepository } from "../src/events/deliveries.js";
import { AutomationRepository } from "../src/automations/repository.js";
import { AutomationExecutor } from "../src/automations/executor.js";
import { createEventHandlers } from "../src/events/registry.js";
import { createServiceRoleClient } from "../src/events/service-client.js";

// Full consumer path against local Supabase + Redis (`pnpm infra:start`): a real stage move
// writes a real outbox row, the envelope is built with the shared dispatcher helper, and the
// real worker app consumes it — handled once, redeliveries acknowledged as duplicates.
// Queue names are shared Redis state, so the suite obliterates its queue first.
const REDIS_URL = process.env["REDIS_URL"] ?? "redis://localhost:6379";

// Isolated BullMQ prefix (CRM-038): turbo runs the API, queue and worker suites in parallel
// and they share Redis — without this, the API drain worker and this app steal each other's jobs.
const PREFIX = "w38";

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
    name: "worker-domain-int",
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
  const deadline = Date.now() + 10_000;
  for (;;) {
    if (predicate()) return;
    if (Date.now() > deadline) throw new Error("timed out waiting for the condition");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
/**
 * Removes a finished job so the same envelope can be published again (CRM-052): BullMQ
 * dedupes a retained jobId without a new delivery, and removing while the worker still holds
 * the lock races — so this waits for a terminal state first. Models the dispatcher's
 * publish-then-crash redelivery window.
 */
async function removeFinished(jobId: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const job = await control.getJob(jobId);
    if (job === undefined) return;
    const state = await job.getState();
    if (state === "completed" || state === "failed") {
      await job.remove();
      return;
    }
    if (Date.now() > deadline) throw new Error("timed out waiting for job completion");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}


let config: WorkerConfig;
let control: Queue;
let publisher: BullMQJobQueue;
let app: WorkerApp;
let owner: TestUser;
let org: TestOrg;
let logger: Logger;
let lines: () => Record<string, unknown>[];

function handledCount(jobId: string): number {
  return lines().filter(
    (line) => line["msg"] === "Handled deal.stage_changed" && line["jobId"] === jobId,
  ).length;
}

function duplicateCount(jobId: string): number {
  return lines().filter(
    (line) => String(line["msg"]).includes("Duplicate delivery") && line["jobId"] === jobId,
  ).length;
}

async function deliveryCount(jobId: string): Promise<number> {
  const { count, error } = await getAdminClient()
    .from("event_deliveries")
    .select("job_id", { count: "exact", head: true })
    .eq("job_id", jobId);
  expect(error).toBeNull();
  return count ?? 0;
}

/** Moves a fresh deal and returns the outbox row the RPC wrote, exactly as the dispatcher sees it. */
async function moveDeal(
  name: string,
): Promise<{ id: string; organization_id: string; event_type: string; payload: unknown }> {
  const stages = await owner.client
    .from("pipeline_stages")
    .select("id, name, position, pipeline_id")
    .eq("organization_id", org.id)
    .order("position");
  expect(stages.error).toBeNull();
  const from = stages.data?.[0];
  const to = stages.data?.find((stage) => stage.name === "Qualified") ?? stages.data?.[1];
  expect(from).toBeDefined();
  expect(to).toBeDefined();

  const created = await owner.client
    .from("deals")
    .insert({
      organization_id: org.id,
      pipeline_id: from?.pipeline_id ?? "",
      pipeline_stage_id: from?.id ?? "",
      name,
      value: 10,
      currency: "USD",
      owner_id: owner.id,
    })
    .select("id")
    .single();
  expect(created.error).toBeNull();
  const dealId = created.data?.id ?? "";

  const moved = await owner.client.rpc("move_deal_to_stage", {
    p_org_id: org.id,
    p_deal_id: dealId,
    p_to_stage_id: to?.id ?? "",
    p_expected_version: 1,
  });
  expect(moved.error).toBeNull();

  const row = await getAdminClient()
    .from("outbox_events")
    .select("id, organization_id, event_type, payload")
    .eq("organization_id", org.id)
    .eq("aggregate_id", dealId)
    .is("published_at", null)
    .single();
  expect(row.error).toBeNull();
  return {
    id: row.data?.id ?? "",
    organization_id: row.data?.organization_id ?? "",
    event_type: row.data?.event_type ?? "",
    payload: row.data?.payload,
  };
}

beforeAll(async () => {
  loadEnvFileIfPresent();
  config = loadWorkerConfig();
  control = new Queue("domain-events", { connection: testConnection(), prefix: PREFIX });
  await control.obliterate({ force: true });
  publisher = new BullMQJobQueue({ redisUrl: REDIS_URL, prefix: PREFIX });
  owner = await createTestUser({ displayName: "Domain Owner" });
  org = await createTestOrg(owner, { name: "Domain Int", slug: `de-${randomUUID().slice(0, 13)}` });
  const captured = memoryLogger();
  logger = captured.logger;
  lines = captured.lines;
  const serviceClient = createServiceRoleClient(config);
  const deliveries = new EventDeliveryRepository(serviceClient);
  const automations = new AutomationRepository(serviceClient, logger);
  const executor = new AutomationExecutor(serviceClient, logger);
  app = await startWorkerApp(config, {
    queue: new BullMQJobQueue({ redisUrl: REDIS_URL, prefix: PREFIX }),
    logger,
    handlers: createEventHandlers(deliveries, automations, executor, logger),
  });
}, 30_000);

afterAll(async () => {
  await app.shutdown();
  await publisher.close();
  await control.close();
  await cleanupTestUsers();
});

describe("deal.stage_changed end to end", () => {
  it("handles a moved deal's event exactly once across redeliveries", async () => {
    const row = await moveDeal("Consume me");
    const envelope = outboxRowToEnvelope(row, `req_${randomUUID().replaceAll("-", "")}`);

    await publisher.publish("domain-events", envelope);
    await waitFor(() => handledCount(envelope.jobId) === 1);
    expect(await deliveryCount(envelope.jobId)).toBe(1);

    // The dispatcher's crash window redelivers the same jobId: acknowledged, never re-handled.
    // (The completed job is removed first: BullMQ dedupes a still-retained jobId without a new
    // delivery, which is queue behavior covered in @atlas/queue — here we model the redelivery.)
    await removeFinished(envelope.jobId);
    await publisher.publish("domain-events", envelope);
    await waitFor(() => duplicateCount(envelope.jobId) === 1);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(handledCount(envelope.jobId)).toBe(1);
    expect(await deliveryCount(envelope.jobId)).toBe(1);
  });

  it("fails a corrupt payload permanently without retrying", async () => {
    const row = await moveDeal("Corrupt me");
    const envelope: JobEnvelope = {
      ...outboxRowToEnvelope(row, `req_${randomUUID().replaceAll("-", "")}`),
      payload: { nope: true },
    };
    await publisher.publish("domain-events", envelope);

    const job = await control.getJob(envelope.jobId);
    const deadline = Date.now() + 10_000;
    for (;;) {
      // A transient failure would still be pending through 5 attempts x backoff (~15s+); a
      // permanent one fails on the first attempt.
      if ((await job?.getState()) === "failed") break;
      if (Date.now() > deadline) throw new Error("timed out waiting for the corrupt job");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    // The delivery was still recorded (dedupe happens before validation), but never handled.
    expect(await deliveryCount(envelope.jobId)).toBe(1);
    expect(handledCount(envelope.jobId)).toBe(0);
  });
});
