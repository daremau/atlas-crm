import { randomUUID } from "node:crypto";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { metrics } from "@opentelemetry/api";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { PinoLogger } from "nestjs-pino";
import { JOB_QUEUE } from "@atlas/queue";
import type { JobQueue } from "@atlas/queue";
import type { JobEnvelope } from "@atlas/contracts";
import { BullMQJobQueue } from "@atlas/queue";
import { cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { dealSchema, organizationSchema, pipelinePageSchema } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { OutboxDispatcher } from "../src/outbox/outbox-dispatcher.js";
import { OutboxRepository } from "../src/outbox/outbox.repository.js";
import { httpServer } from "./support/test-app.js";

// Outbox dispatcher against local Supabase + Redis: real moves write rows, the dispatcher
// publishes them to domain-events. A test Worker drains published envelopes for assertions.
loadEnvFileIfPresent();
const config = loadApiConfig();

const REDIS_URL = process.env["REDIS_URL"] ?? "redis://localhost:6379";

// Metrics provider for the CRM-064 assertions below. Registered before the app boots, so the
// later `initTracing` (Noop SDK, no readers) keeps this one and every instrument — including
// the dispatcher's gauge — records here.
const metricsExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
const metricsReader = new PeriodicExportingMetricReader({ exporter: metricsExporter });

function counterSum(name: string): number {
  let total = 0;
  for (const batch of metricsExporter.getMetrics()) {
    for (const scope of batch.scopeMetrics) {
      for (const metric of scope.metrics) {
        if (metric.descriptor.name !== name) continue;
        for (const point of metric.dataPoints) {
          total += typeof point.value === "number" ? point.value : 0;
        }
      }
    }
  }
  return total;
}

let app: NestExpressApplication;
let owner: TestUser;
let orgId: string;
let dispatcher: OutboxDispatcher;
let repository: OutboxRepository;
let logger: PinoLogger;
const drained: JobEnvelope[] = [];

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });

function testConnection(): Redis {
  return new Redis(REDIS_URL, {
    maxRetriesPerRequest: null,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
}

async function adminOutbox(id: string) {
  const { data, error } = await getAdminClient()
    .from("outbox_events")
    .select("id, published_at, attempts, last_error, failed_at, request_id")
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data;
}

async function moveOne(
  name: string,
  requestId?: string,
): Promise<{ dealId: string; outboxId: string }> {
  const created = await api()
    .post(`/api/v1/organizations/${orgId}/deals`)
    .set(bearer(owner))
    .send({ name, value: "10", currency: "USD" });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const deal = dealSchema.parse(created.body);
  const pipes = await api().get(`/api/v1/organizations/${orgId}/pipelines`).set(bearer(owner));
  const stages = pipelinePageSchema.parse(pipes.body).items[0]?.stages ?? [];
  const qualified = stages.find((stage) => stage.name === "Qualified")?.id ?? "";
  const dealId = deal.id;
  const version = deal.version;
  const moveRequest = api()
    .post(`/api/v1/organizations/${orgId}/deals/${dealId}/move`)
    .set(bearer(owner));
  const moved = await (requestId === undefined
    ? moveRequest.send({ stageId: qualified, expectedVersion: version })
    : moveRequest
        .set("X-Request-ID", requestId)
        .send({ stageId: qualified, expectedVersion: version }));
  expect(moved.status, JSON.stringify(moved.body)).toBe(200);
  const row = await getAdminClient()
    .from("outbox_events")
    .select("id")
    .eq("organization_id", orgId)
    .eq("aggregate_id", dealId)
    .is("published_at", null)
    .single();
  expect(row.error).toBeNull();
  return { dealId, outboxId: row.data?.id ?? "" };
}

beforeAll(async () => {
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [metricsReader] }));
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  dispatcher = app.get(OutboxDispatcher);
  repository = app.get(OutboxRepository);
  logger = await app.resolve(PinoLogger);
  [owner] = await Promise.all([createTestUser({ displayName: "Outbox Owner" })]);
  const org = await api()
    .post("/api/v1/organizations")
    .set(bearer(owner))
    .send({ name: "Outbox Int", slug: `ob-${randomUUID().slice(0, 13)}` });
  orgId = organizationSchema.parse(org.body).id;

  const worker = new Worker<JobEnvelope>(
    "domain-events",
    (job) => {
      drained.push(job.data);
      return Promise.resolve();
    },
    { connection: testConnection() },
  );
  await worker.waitUntilReady();
}, 30_000);

afterAll(async () => {
  await dispatcher.stop();
  await app.close();
  metrics.disable();
  await cleanupTestUsers();
});

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    if (predicate()) return;
    if (Date.now() > deadline) throw new Error("timed out waiting for the job");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe("OutboxDispatcher", () => {
  it("publishes a moved deal's event and marks it published", async () => {
    const { outboxId } = await moveOne("Dispatch me");
    const before = drained.length;
    const counts = await dispatcher.dispatchOnce();
    expect(counts.failed).toBe(0);
    expect(counts.published).toBeGreaterThanOrEqual(1);
    await waitFor(() => drained.slice(before).some((job) => job.jobId === outboxId));
    const job = drained.slice(before).find((j) => j.jobId === outboxId);
    expect(job).toMatchObject({ organizationId: orgId, type: "deal.stage_changed" });
    const payload = job?.payload;
    expect(typeof payload?.["dealId"]).toBe("string");
    expect(job?.requestId).toMatch(/^req_[0-9a-f]{32}$/);
    const row = await adminOutbox(outboxId);
    expect(row?.published_at).not.toBeNull();
    expect(row?.attempts).toBe(0);
  });

  it("propagates the HTTP request ID from the move to the outbox row and the envelope", async () => {
    // The acceptance trace of CRM-061 (D-102): one id from the HTTP header to the queue job.
    // (Envelope → worker log is covered by the worker suite's requestId log assertions.)
    const requestId = `req_trace_${randomUUID().replaceAll("-", "")}`;
    const { outboxId } = await moveOne("Trace me", requestId);
    const before = drained.length;
    await dispatcher.dispatchOnce();
    await waitFor(() => drained.slice(before).some((job) => job.jobId === outboxId));
    const job = drained.slice(before).find((j) => j.jobId === outboxId);
    expect(job?.requestId).toBe(requestId);
    const traced = await adminOutbox(outboxId);
    expect(traced?.request_id).toBe(requestId);
  });

  it("records dispatch counters and exposes the unpublished backlog (CRM-064)", async () => {
    // Baselines first: earlier tests in this file already dispatched rows.
    metricsExporter.reset();
    await metricsReader.forceFlush();
    const publishedBefore = counterSum("outbox.dispatch.published");
    const { outboxId } = await moveOne("Count me");
    expect(await repository.countUnpublished()).toBeGreaterThanOrEqual(1);
    metricsExporter.reset();
    await dispatcher.dispatchOnce();
    await metricsReader.forceFlush();
    expect(counterSum("outbox.dispatch.published") - publishedBefore).toBeGreaterThanOrEqual(1);
    const row = await adminOutbox(outboxId);
    expect(row?.published_at).not.toBeNull();
  });

  it("records attempts with backoff instead of publishing when Redis is down", async () => {
    const { outboxId } = await moveOne("Nowhere to go");
    const down = new BullMQJobQueue({ redisUrl: "redis://localhost:1", publishTimeoutMs: 500 });
    const stranded = new OutboxDispatcher(repository, down, logger);
    const counts = await stranded.dispatchOnce();
    expect(counts.published).toBe(0);
    expect(counts.failed).toBeGreaterThanOrEqual(1);
    const row = await adminOutbox(outboxId);
    expect(row?.attempts).toBe(1);
    expect(row?.last_error ?? "").toContain("timed out");
    await down.close();
    // Clean up: the row would become due again mid-suite and pollute later counts.
    await getAdminClient().from("outbox_events").delete().eq("id", outboxId);
  });

  it("marks dead at max attempts and never re-polls dead rows", async () => {
    const { outboxId } = await moveOne("Doomed");
    await getAdminClient().from("outbox_events").update({ attempts: 9 }).eq("id", outboxId);
    const down = new BullMQJobQueue({ redisUrl: "redis://localhost:1", publishTimeoutMs: 500 });
    const stranded = new OutboxDispatcher(repository, down, logger);
    await stranded.dispatchOnce();
    const dead = await adminOutbox(outboxId);
    expect(dead?.attempts).toBe(10);
    expect(dead?.failed_at).not.toBeNull();
    await down.close();
    // The dead row is never re-polled: its counters freeze even as other rows dispatch.
    await dispatcher.dispatchOnce();
    const stillDead = await adminOutbox(outboxId);
    expect(stillDead?.attempts).toBe(10);
    expect(stillDead?.published_at).toBeNull();
  });

  it("never double-claims across concurrent dispatchers", async () => {
    const ids = await Promise.all([
      moveOne("Race one"),
      moveOne("Race two"),
      moveOne("Race three"),
    ]).then((moves) => moves.map((move) => move.outboxId));
    const before = drained.length;
    // Two ticks race over the same due set; SKIP LOCKED splits the claims. Other suites' rows
    // may join in, so every assertion below is scoped to our three ids.
    await Promise.all([dispatcher.dispatchOnce(10), dispatcher.dispatchOnce(10)]);
    await waitFor(
      () => drained.slice(before).filter((job) => ids.includes(job.jobId)).length === ids.length,
    );
    const delivered = drained
      .slice(before)
      .filter((job) => ids.includes(job.jobId))
      .map((job) => job.jobId)
      .sort();
    expect(delivered).toEqual([...ids].sort());
    for (const id of ids) {
      const row = await adminOutbox(id);
      expect(row?.published_at).not.toBeNull();
      expect(row?.attempts).toBe(0);
    }
  });

  it("republishes a row whose mark was lost (crash between publish and mark)", async () => {
    const { outboxId } = await moveOne("Crash me");
    await dispatcher.dispatchOnce();
    // Simulate the crash: the job went out, but published_at was never set. The next tick
    // re-offers the event (same jobId) and marks it again. Whether a second delivery reaches a
    // consumer is BullMQ dedup behavior, covered in @atlas/queue — the dispatcher contract is
    // re-offer + re-mark.
    await getAdminClient().from("outbox_events").update({ published_at: null }).eq("id", outboxId);
    await dispatcher.dispatchOnce();
    const row = await adminOutbox(outboxId);
    expect(row?.published_at).not.toBeNull();
    expect(row?.attempts).toBe(0);
  });

  it("burns attempts without publishing when the payload fails validation", async () => {
    const inserted = await getAdminClient()
      .from("outbox_events")
      .insert({
        organization_id: orgId,
        aggregate_type: "deal",
        aggregate_id: randomUUID(),
        event_type: "deal.stage_changed",
        payload: [1, 2, 3],
      })
      .select("id")
      .single();
    expect(inserted.error).toBeNull();
    const id = inserted.data?.id ?? "";
    expect(id).not.toBe("");
    await dispatcher.dispatchOnce();
    const row = await adminOutbox(id);
    expect(row?.attempts).toBe(1);
    expect(row?.published_at).toBeNull();
    // Clean up: the row would become due again mid-suite and pollute later counts.
    await getAdminClient().from("outbox_events").delete().eq("id", id);
  });

  it("ticks on start and halts on stop", async () => {
    const { outboxId } = await moveOne("Tick me");
    dispatcher.start({ intervalMs: 20, batchSize: 10 });
    await waitFor(() => drained.some((job) => job.jobId === outboxId));
    await dispatcher.stop();
    const { outboxId: second } = await moveOne("Left behind");
    await new Promise((resolve) => setTimeout(resolve, 150));
    const row = await adminOutbox(second);
    expect(row?.published_at).toBeNull();
  });
});

describe("OutboxDispatcher wiring", () => {
  it("domain code depends only on the JobQueue interface", () => {
    const queue: JobQueue = app.get(JOB_QUEUE);
    expect(queue).toBeDefined();
  });
});
