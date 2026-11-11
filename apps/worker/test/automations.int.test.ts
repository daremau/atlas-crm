import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEnvFileIfPresent, loadWorkerConfig } from "@atlas/config";
import type { WorkerConfig } from "@atlas/config";
import { createLogger } from "@atlas/logger";
import type { Logger } from "@atlas/logger";
import { outboxRowToEnvelope } from "@atlas/contracts";
import type { AutomationCondition } from "@atlas/contracts";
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

// Automation evaluation against local Supabase + Redis (`pnpm infra:start`): a real stage move
// feeds the real worker app, and only the matching enabled rule gains a PENDING execution.
// Isolated BullMQ prefix (CRM-038 pattern): the API, queue and worker suites run in parallel
// on shared Redis and must never steal each other's jobs.
const REDIS_URL = process.env["REDIS_URL"] ?? "redis://localhost:6379";
const PREFIX = "w51";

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
    name: "worker-automation-int",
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
let lines: () => Record<string, unknown>[];
let toStageId: string;

async function executionsFor(eventId: string): Promise<{ rule_id: string; status: string }[]> {
  const { data, error } = await getAdminClient()
    .from("automation_executions")
    .select("rule_id, status")
    .eq("event_id", eventId);
  expect(error).toBeNull();
  return (data ?? []).map((row) => ({ rule_id: row.rule_id, status: row.status }));
}

async function createRule(input: {
  name: string;
  enabled: boolean;
  conditions: AutomationCondition[];
}): Promise<string> {
  // Created as the owner through RLS (the production path), not via admin: the CHECK helper
  // is executable by `authenticated`, and the insert policy pins `created_by = auth.uid()`.
  const { data, error } = await owner.client
    .from("automation_rules")
    .insert({
      organization_id: org.id,
      name: input.name,
      enabled: input.enabled,
      trigger_type: "deal.stage_changed",
      conditions: input.conditions,
      actions: [
        { type: "create_task", title: "Manager review required", assignee: "rule_creator" },
      ],
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data?.id ?? "";
}

/** Moves a fresh 10.00 deal to the Qualified stage and returns the outbox row. */
async function moveDeal(): Promise<{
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
  const to = stages.data?.find((stage) => stage.name === "Qualified") ?? stages.data?.[1];
  toStageId = to?.id ?? "";

  const created = await owner.client
    .from("deals")
    .insert({
      organization_id: org.id,
      pipeline_id: from?.pipeline_id ?? "",
      pipeline_stage_id: from?.id ?? "",
      name: "Automation deal",
      value: 10,
      currency: "USD",
      owner_id: owner.id,
    })
    .select("id")
    .single();
  expect(created.error).toBeNull();

  const moved = await owner.client.rpc("move_deal_to_stage", {
    p_org_id: org.id,
    p_deal_id: created.data?.id ?? "",
    p_to_stage_id: to?.id ?? "",
    p_expected_version: 1,
  });
  expect(moved.error).toBeNull();

  const row = await getAdminClient()
    .from("outbox_events")
    .select("id, organization_id, event_type, payload")
    .eq("organization_id", org.id)
    .eq("aggregate_id", created.data?.id ?? "")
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
  owner = await createTestUser({ displayName: "Automation Owner" });
  org = await createTestOrg(owner, {
    name: "Automation Int",
    slug: `au-${randomUUID().slice(0, 13)}`,
  });
  const captured = memoryLogger();
  lines = captured.lines;
  const supabase = createServiceRoleClient(config);
  app = await startWorkerApp(config, {
    queue: new BullMQJobQueue({ redisUrl: REDIS_URL, prefix: PREFIX }),
    logger: captured.logger,
    handlers: createEventHandlers(
      new EventDeliveryRepository(supabase),
      new AutomationRepository(supabase, captured.logger),
      new AutomationExecutor(supabase, captured.logger),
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

describe("automation evaluator end to end", () => {
  it("records a PENDING execution only for the matching enabled rule", async () => {
    const row = await moveDeal();
    const matching = await createRule({
      name: "Matching",
      enabled: true,
      conditions: [
        { field: "stage", operator: "equals", value: toStageId },
        { field: "value", operator: "gte", value: "5.00" },
      ],
    });
    await createRule({
      name: "Wrong stage",
      enabled: true,
      conditions: [{ field: "stage", operator: "equals", value: randomUUID() }],
    });
    await createRule({
      name: "Too rich",
      enabled: true,
      conditions: [{ field: "value", operator: "gt", value: "999999.00" }],
    });
    await createRule({
      name: "Disabled match",
      enabled: false,
      conditions: [{ field: "stage", operator: "equals", value: toStageId }],
    });

    const envelope = outboxRowToEnvelope(row, `req_${randomUUID().replaceAll("-", "")}`);
    await publisher.publish("domain-events", envelope);
    await waitFor(() =>
      lines().some(
        (line) =>
          line["msg"] === "Automation evaluation completed" && line["jobId"] === envelope.jobId,
      ),
    );

    // Evaluation recorded the trigger and the executor (CRM-052) completed it: exactly the
    // matching rule, nothing for the wrong-stage, too-rich or disabled rules.
    await waitFor(() =>
      executionsFor(envelope.jobId).then(
        (rows) => rows.length === 1 && rows[0]?.status === "COMPLETED",
      ),
    );
    expect(await executionsFor(envelope.jobId)).toEqual([
      { rule_id: matching, status: "COMPLETED" },
    ]);

    // The dispatcher's crash window redelivers the same event: the delivery acks first (and the
    // execution upsert would create nothing even if evaluation ran again), and the completed
    // execution is never performed twice.
    await removeFinished(envelope.jobId);
    await publisher.publish("domain-events", envelope);
    await waitFor(
      () =>
        lines().filter(
          (line) =>
            String(line["msg"]).includes("Duplicate delivery") && line["jobId"] === envelope.jobId,
        ).length === 1,
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await executionsFor(envelope.jobId)).toEqual([
      { rule_id: matching, status: "COMPLETED" },
    ]);
  });
});
