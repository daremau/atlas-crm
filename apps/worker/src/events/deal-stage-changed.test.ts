import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "@atlas/logger";
import type { Logger } from "@atlas/logger";
import type { DealStageChangedEvent, JobEnvelope } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import { makeDealStageChangedHandler } from "./deal-stage-changed.js";
import type { AutomationExecutor } from "../automations/executor.js";
import type { AutomationRepository } from "../automations/repository.js";
import type { EventDeliveryRepository } from "./deliveries.js";

const ORG = randomUUID();
const DEAL = randomUUID();

function payload(overrides: Partial<DealStageChangedEvent> = {}): DealStageChangedEvent {
  return {
    schemaVersion: 1,
    organizationId: ORG,
    dealId: DEAL,
    pipelineId: randomUUID(),
    fromStageId: randomUUID(),
    toStageId: randomUUID(),
    fromStageType: "OPEN",
    toStageType: "OPEN",
    actorId: randomUUID(),
    dealVersion: 2,
    occurredAt: new Date().toISOString(),
    ...overrides,
  };
}

function envelope(payloadValue: unknown, organizationId: string = ORG): JobEnvelope {
  return {
    jobId: randomUUID(),
    requestId: `req_${randomUUID().replaceAll("-", "")}`,
    organizationId,
    type: "deal.stage_changed",
    payload: payloadValue as Record<string, unknown>,
    createdAt: new Date().toISOString(),
  };
}

function setup(first: boolean): {
  handler: (envelope: JobEnvelope) => Promise<void>;
  lines: Record<string, unknown>[];
  logger: Logger;
  recordDelivery: ReturnType<typeof vi.fn>;
} {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    level: "debug",
    destination: {
      write: (chunk: string) => {
        lines.push(JSON.parse(chunk) as Record<string, unknown>);
      },
    },
  });
  const recordDelivery = vi.fn((): Promise<{ first: boolean }> => Promise.resolve({ first }));
  const repo = { recordDelivery } as unknown as EventDeliveryRepository;
  const automations = {
    listEnabledRules: () => Promise.resolve([]),
    getDealValue: () => Promise.resolve("10.00"),
    createPendingExecutions: () => Promise.resolve({ created: 0 }),
  } as unknown as AutomationRepository;
  const executor = {
    executeDue: () => Promise.resolve({ executed: 0, skipped: 0, failed: 0 }),
  } as unknown as AutomationExecutor;
  return {
    handler: makeDealStageChangedHandler(repo, automations, executor, logger),
    lines,
    logger,
    recordDelivery,
  };
}

describe("deal.stage_changed handler", () => {
  it("records the delivery and logs the handling with deal fields", async () => {
    const { handler, lines, recordDelivery } = setup(true);
    const body = envelope(payload());
    await handler(body);

    expect(recordDelivery).toHaveBeenCalledExactlyOnceWith({
      jobId: body.jobId,
      organizationId: ORG,
      eventType: "deal.stage_changed",
    });
    const handled = lines.find((line) => line["msg"] === "Handled deal.stage_changed");
    expect(handled).toMatchObject({
      operation: "worker.event",
      jobId: body.jobId,
      requestId: body.requestId,
      organizationId: ORG,
      dealId: DEAL,
      dealVersion: 2,
    });
  });

  it("acknowledges a redelivery without a second side effect", async () => {
    const { handler, lines } = setup(false);
    await handler(envelope(payload()));
    expect(lines.some((line) => line["msg"] === "Handled deal.stage_changed")).toBe(false);
    const duplicate = lines.find((line) => String(line["msg"]).includes("Duplicate delivery"));
    expect(duplicate?.["level"]).toBe(40);
  });

  it("fails permanently on a corrupt payload", async () => {
    const { handler } = setup(true);
    await expect(handler(envelope({ nope: true }))).rejects.toBeInstanceOf(PermanentError);
  });

  it("fails permanently when the payload tenant mismatches the envelope", async () => {
    const { handler } = setup(true);
    const body = envelope(payload(), randomUUID());
    await expect(handler(body)).rejects.toBeInstanceOf(PermanentError);
  });
});
