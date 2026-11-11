import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEnvFileIfPresent, loadWorkerConfig } from "@atlas/config";
import type { WorkerConfig } from "@atlas/config";
import { createLogger } from "@atlas/logger";
import type { Logger } from "@atlas/logger";
import type { AutomationCondition } from "@atlas/contracts";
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

// Idempotent execution against local Supabase + Redis (`pnpm infra:start`): a matching rule
// gains exactly one task and a COMPLETED execution, no matter how often the event is
// redelivered or how many sweeps race. Isolated BullMQ prefix (CRM-038 pattern): suites run
// in parallel on shared Redis and must never steal each other's jobs.
const REDIS_URL = process.env["REDIS_URL"] ?? "redis://localhost:6379";
const PREFIX = "w52";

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
    name: "worker-execution-int",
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

async function waitFor(predicate: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    if (await predicate()) return;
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
let executor: AutomationExecutor;
let toStageId: string;
let dealId: string;

async function taskCount(): Promise<number> {
  const { count, error } = await getAdminClient()
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", org.id);
  expect(error).toBeNull();
  return count ?? 0;
}

async function executionStatus(eventId: string): Promise<string | null> {
  const { data, error } = await getAdminClient()
    .from("automation_executions")
    .select("status")
    .eq("event_id", eventId)
    .limit(1)
    .maybeSingle();
  expect(error).toBeNull();
  return data?.status ?? null;
}

async function createRule(conditions: AutomationCondition[]): Promise<string> {
  const { data, error } = await owner.client
    .from("automation_rules")
    .insert({
      organization_id: org.id,
      name: "Review big proposal",
      enabled: true,
      trigger_type: "deal.stage_changed",
      conditions,
      actions: [
        {
          type: "create_task",
          title: "Manager review required",
          assignee: "deal_owner",
          priority: "HIGH",
          dueInDays: 3,
        },
      ],
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data?.id ?? "";
}

/** Moves a fresh deal to the named stage and returns the outbox row. */
async function moveDeal(
  stageName = "Qualified",
  value = 25000,
): Promise<{
  id: string;
  organization_id: string;
  event_type: string;
  payload: unknown;
}> {
  const stages = await owner.client
    .from("pipeline_stages")
    .select("id, name, position, pipeline_id")
    .eq("organization_id", org.id)
    .order("position");
  expect(stages.error).toBeNull();
  const from = stages.data?.[0];
  const to = stages.data?.find((stage) => stage.name === stageName) ?? stages.data?.[1];
  toStageId = to?.id ?? "";

  const created = await owner.client
    .from("deals")
    .insert({
      organization_id: org.id,
      pipeline_id: from?.pipeline_id ?? "",
      pipeline_stage_id: from?.id ?? "",
      name: "Execution deal",
      value,
      currency: "USD",
      owner_id: owner.id,
    })
    .select("id")
    .single();
  expect(created.error).toBeNull();
  dealId = created.data?.id ?? "";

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
  owner = await createTestUser({ displayName: "Execution Owner" });
  org = await createTestOrg(owner, {
    name: "Execution Int",
    slug: `ex-${randomUUID().slice(0, 13)}`,
  });
  const captured = memoryLogger();
  const supabase = createServiceRoleClient(config);
  executor = new AutomationExecutor(supabase, captured.logger);
  app = await startWorkerApp(config, {
    queue: new BullMQJobQueue({ redisUrl: REDIS_URL, prefix: PREFIX }),
    logger: captured.logger,
    handlers: createEventHandlers(
      new EventDeliveryRepository(supabase),
      new AutomationRepository(supabase, captured.logger),
      executor,
      captured.logger,
    ),
  });
}, 30_000);

afterAll(async () => {
  await app.shutdown();
  await publisher.close();
  await control.close();
  await cleanupTestUsers();
});

describe("automation execution end to end", () => {
  it("creates exactly one task and completes the execution", async () => {
    const row = await moveDeal();
    await createRule([
      { field: "stage", operator: "equals", value: toStageId },
      { field: "value", operator: "gte", value: "20000.00" },
    ]);

    const envelope = outboxRowToEnvelope(row, `req_${randomUUID().replaceAll("-", "")}`);
    await publisher.publish("domain-events", envelope);
    await waitFor(() => taskCount().then((count) => count === 1));
    expect(await executionStatus(envelope.jobId)).toBe("COMPLETED");

    const task = await getAdminClient()
      .from("tasks")
      .select("title, assigned_to, deal_id, priority")
      .eq("organization_id", org.id)
      .limit(1)
      .single();
    expect(task.error).toBeNull();
    expect(task.data).toMatchObject({
      title: "Manager review required",
      assigned_to: owner.id,
      deal_id: dealId,
      priority: "HIGH",
    });
  });

  it("creates no duplicate task on redelivery or concurrent sweeps", async () => {
    const row = await moveDeal();
    const envelope = outboxRowToEnvelope(row, `req_${randomUUID().replaceAll("-", "")}`);
    await publisher.publish("domain-events", envelope);
    await waitFor(() => taskCount().then((count) => count === 2));

    // Two concurrent sweeps race over the same PENDING rows: the row lock admits one claimer.
    const before = await taskCount();
    await Promise.all([
      executor.executeDue(org.id, envelope.jobId, dealId, envelope.requestId),
      executor.executeDue(org.id, envelope.jobId, dealId, envelope.requestId),
    ]);
    expect(await taskCount()).toBe(before);

    // The dispatcher's crash window redelivers the same event: already COMPLETED, skip.
    await removeFinished(envelope.jobId);
    await publisher.publish("domain-events", envelope);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(await taskCount()).toBe(before);
    expect(await executionStatus(envelope.jobId)).toBe("COMPLETED");
  });

  it("marks FAILED without a task when the deal is gone", async () => {
    // A PENDING execution whose deal vanished before the sweep: evaluation ran while the deal
    // existed (or, here, the row is seeded directly), so the executor — not the evaluator —
    // observes the missing deal and fails the execution instead of performing.
    const row = await moveDeal();
    const ruleId = await createRule([
      { field: "stage", operator: "equals", value: toStageId },
      { field: "value", operator: "gte", value: "20000.00" },
    ]);
    const eventId = row.id;
    const seeded = await getAdminClient().from("automation_executions").insert({
      organization_id: org.id,
      rule_id: ruleId,
      event_id: eventId,
      status: "PENDING",
    });
    expect(seeded.error).toBeNull();
    await getAdminClient().from("deals").delete().eq("id", dealId);

    const before = await taskCount();
    const outcome = await executor.executeDue(org.id, eventId, dealId, "req_test");
    expect(outcome).toEqual({ executed: 0, skipped: 0, failed: 1 });
    expect(await executionStatus(eventId)).toBe("FAILED");
    expect(await taskCount()).toBe(before);
  });

  it("E2E: rule fires on a Proposal move over 20000 with audit and timeline entries", async () => {
    // The issue's acceptance scenario, through every real component: rule → move → consume.
    const row = await moveDeal("Proposal", 25001);
    await createRule([
      { field: "stage", operator: "equals", value: toStageId },
      { field: "value", operator: "gt", value: "20000.00" },
    ]);

    const envelope = outboxRowToEnvelope(row, `req_${randomUUID().replaceAll("-", "")}`);
    await publisher.publish("domain-events", envelope);
    await waitFor(() => executionStatus(envelope.jobId).then((status) => status === "COMPLETED"));

    // The task appears with the action's configuration and the triggering deal link.
    const task = await getAdminClient()
      .from("tasks")
      .select("id, title, assigned_to, deal_id, priority")
      .eq("organization_id", org.id)
      .eq("deal_id", dealId)
      .limit(1)
      .single();
    expect(task.error).toBeNull();
    expect(task.data).toMatchObject({
      title: "Manager review required",
      assigned_to: owner.id,
      deal_id: dealId,
      priority: "HIGH",
    });

    // The same transaction wrote the audit row and the SYSTEM timeline activity.
    const audit = await getAdminClient()
      .from("audit_events")
      .select("action, actor_id, entity_id, after_data")
      .eq("organization_id", org.id)
      .eq("entity_id", task.data?.id ?? "")
      .limit(1)
      .single();
    expect(audit.error).toBeNull();
    expect(audit.data).toMatchObject({
      action: "task.created",
      actor_id: owner.id,
      entity_id: task.data?.id ?? "",
    });

    // The deal timeline also carries stage-change entries, so find ours by kind.
    const activities = await getAdminClient()
      .from("activities")
      .select("type, body, deal_id, metadata")
      .eq("organization_id", org.id)
      .eq("deal_id", dealId);
    expect(activities.error).toBeNull();
    const created = (activities.data ?? []).find(
      (entry) => (entry.metadata as { kind?: unknown } | null)?.kind === "task.created",
    );
    expect(created).toMatchObject({ type: "SYSTEM", body: null, deal_id: dealId });
    expect(created?.metadata).toMatchObject({
      kind: "task.created",
      taskId: task.data?.id ?? "",
      title: "Manager review required",
    });
  });
});
