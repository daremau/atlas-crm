import { randomUUID } from "node:crypto";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PinoLogger } from "nestjs-pino";
import { trace } from "@opentelemetry/api";
import { extractTraceContext } from "@atlas/tracing";
import { loadApiConfig, loadEnvFileIfPresent } from "@atlas/config";
import { cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import type { JobEnvelope } from "@atlas/contracts";
import type { JobQueue } from "@atlas/queue";
import { dealSchema, organizationSchema, pipelinePageSchema } from "@atlas/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { OutboxDispatcher } from "../src/outbox/outbox-dispatcher.js";
import { OutboxRepository } from "../src/outbox/outbox.repository.js";
import { httpServer } from "./support/test-app.js";

// CRM-063 (D-104): one trace from the HTTP move through the outbox row into the queue envelope.
// The API wraps the move in a span and stores its traceparent on the row; the dispatcher
// forwards the identical string, and the worker rebuilds the same trace id from it.
loadEnvFileIfPresent();
const config = loadApiConfig();

let app: NestExpressApplication;
let owner: TestUser;
let orgId: string;
let dispatcher: OutboxDispatcher;
let repository: OutboxRepository;
let logger: PinoLogger;

const api = () => request(httpServer(app));
const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });

const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  dispatcher = app.get(OutboxDispatcher);
  repository = app.get(OutboxRepository);
  logger = await app.resolve(PinoLogger);
  [owner] = await Promise.all([createTestUser({ displayName: "Trace Owner" })]);
  const org = await api()
    .post("/api/v1/organizations")
    .set(bearer(owner))
    .send({ name: "Trace Org", slug: `tr-${randomUUID().slice(0, 13)}` });
  orgId = organizationSchema.parse(org.body).id;
}, 30_000);

afterAll(async () => {
  await dispatcher.stop();
  await app.close();
  await cleanupTestUsers();
});

describe("trace propagation (API -> outbox -> envelope)", () => {
  it("stores the move span's traceparent on the row and publishes it verbatim", async () => {
    const created = await api()
      .post(`/api/v1/organizations/${orgId}/deals`)
      .set(bearer(owner))
      .send({ name: "Traced move", value: "10", currency: "USD" });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const deal = dealSchema.parse(created.body);
    const pipes = await api().get(`/api/v1/organizations/${orgId}/pipelines`).set(bearer(owner));
    const stages = pipelinePageSchema.parse(pipes.body).items[0]?.stages ?? [];
    const qualified = stages.find((stage) => stage.name === "Qualified")?.id ?? "";
    expect(qualified).not.toBe("");

    const moved = await api()
      .post(`/api/v1/organizations/${orgId}/deals/${deal.id}/move`)
      .set(bearer(owner))
      .send({ stageId: qualified, expectedVersion: deal.version });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);

    const admin = getAdminClient();
    const row = await admin
      .from("outbox_events")
      .select("id, request_id, traceparent")
      .eq("organization_id", orgId)
      .eq("aggregate_id", deal.id)
      .is("published_at", null)
      .single();
    expect(row.error).toBeNull();
    const outboxId = row.data?.id ?? "";
    const storedRequestId = row.data?.request_id ?? "";
    const storedTraceparent = row.data?.traceparent ?? "";
    expect(outboxId).not.toBe("");
    expect(storedRequestId).toMatch(/^req_/);
    expect(storedTraceparent).toMatch(TRACEPARENT);

    const published: JobEnvelope[] = [];
    const stubQueue: JobQueue = {
      publish: (queue: string, envelope: JobEnvelope) => {
        expect(queue).toBe("domain-events");
        published.push(envelope);
        return Promise.resolve();
      },
      close: () => Promise.resolve(),
      consume: () => Promise.resolve({ close: () => Promise.resolve() }),
    };
    const capturing = new OutboxDispatcher(repository, stubQueue, logger);
    await capturing.dispatchOnce(10);
    const envelope = published.find((job) => job.jobId === outboxId);
    expect(envelope).toBeDefined();
    expect(envelope?.traceparent).toBe(storedTraceparent);
    expect(envelope?.requestId).toBe(storedRequestId);

    // The worker side of the contract: the string rebuilds the same trace id.
    const expectedTraceId = storedTraceparent.split("-")[1] ?? "";
    const extracted = extractTraceContext(envelope?.traceparent);
    expect(extracted).toBeDefined();
    if (extracted !== undefined) {
      expect(trace.getSpanContext(extracted)?.traceId).toBe(expectedTraceId);
    }
  });
});
