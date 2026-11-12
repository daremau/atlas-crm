import { describe, expect, it, vi } from "vitest";
import { createLogger } from "@atlas/logger";
import type { JobEnvelope } from "@atlas/contracts";
import { makeDealStageChangedHandler } from "./deal-stage-changed.js";
import { EventDeliveryRepository } from "./deliveries.js";
import type { AutomationRepository } from "../automations/repository.js";
import type { AutomationExecutor } from "../automations/executor.js";

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "22222222-2222-4222-8222-222222222222";

function envelope(payload: unknown): JobEnvelope {
  return {
    jobId: EVENT,
    requestId: "req_test",
    organizationId: ORG,
    type: "deal.stage_changed",
    payload: payload as Record<string, unknown>,
    createdAt: new Date().toISOString(),
  };
}

function setup() {
  const logger = createLogger({ level: "silent" });
  const upsertSelect = vi.fn(() =>
    // Empty: the delivery was recorded before, so this is a redelivery and only the
    // pending-execution sweep runs.
    Promise.resolve({ data: [], error: null }),
  );
  const client = {
    from: vi.fn(() => ({ upsert: () => ({ select: upsertSelect }) })),
  };
  const deliveries = new EventDeliveryRepository(client as never);
  const automations = {} as unknown as AutomationRepository;
  const executeDue = vi.fn(() => Promise.resolve({ executed: 0, skipped: 0, failed: 0 }));
  const executor = { executeDue } as unknown as AutomationExecutor;
  const handler = makeDealStageChangedHandler(deliveries, automations, executor, logger);
  return { handler, executeDue };
}

describe("deal.stage_changed redelivery sweep", () => {
  it("sweeps without evaluating when the payload no longer parses", async () => {
    const { handler, executeDue } = setup();
    await handler(envelope({ nope: true }));
    expect(executeDue).not.toHaveBeenCalled();
  });

  it("sweeps without evaluating when the envelope tenant mismatches the event", async () => {
    const { handler, executeDue } = setup();
    await handler(
      envelope({
        schemaVersion: 1,
        organizationId: "99999999-9999-4999-8999-999999999999",
        dealId: "33333333-3333-4333-8333-333333333333",
        pipelineId: "44444444-4444-4444-8444-444444444444",
        fromStageId: "55555555-5555-4555-8555-555555555555",
        toStageId: "66666666-6666-4666-8666-666666666666",
        fromStageType: "OPEN",
        toStageType: "OPEN",
        actorId: "77777777-7777-4777-8777-777777777777",
        dealVersion: 2,
        occurredAt: "2026-11-12T00:00:00.000Z",
      }),
    );
    expect(executeDue).not.toHaveBeenCalled();
  });
});
