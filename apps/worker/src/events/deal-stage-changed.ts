import type { Logger } from "@atlas/logger";
import type { JobEnvelope } from "@atlas/contracts";
import { dealStageChangedEventSchema } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import type { EventDeliveryRepository } from "./deliveries.js";
import type { AutomationRepository } from "../automations/repository.js";
import type { AutomationExecutor } from "../automations/executor.js";
import { evaluateDealStageChanged } from "../automations/evaluator.js";

/**
 * A redelivery carries no validated event (validation ran on the first delivery), but pending
 * executions for the event may still be unclaimed — a crash between PENDING-insert and the
 * sweep orphans them otherwise. Re-parse the envelope best-effort: unparsable means the first
 * delivery already failed loudly, so there is nothing to sweep.
 */
async function sweepDuplicate(envelope: JobEnvelope, executor: AutomationExecutor): Promise<void> {
  const parsed = dealStageChangedEventSchema.safeParse(envelope.payload);
  if (!parsed.success) return;
  if (parsed.data.organizationId !== envelope.organizationId) return;
  await executor.executeDue(
    envelope.organizationId,
    envelope.jobId,
    parsed.data.dealId,
    envelope.requestId,
  );
}

/**
 * `deal.stage_changed` consumer (CRM-038): idempotent on the outbox id (`jobId`, D-058).
 * The delivery is recorded before anything else. The first delivery evaluates automations
 * (CRM-051) and then executes due executions (CRM-052); a redelivery skips evaluation but
 * still sweeps pending executions, so a crash between PENDING-insert and execution can never
 * orphan work (D-093).
 */
export function makeDealStageChangedHandler(
  deliveries: EventDeliveryRepository,
  automations: AutomationRepository,
  executor: AutomationExecutor,
  logger: Logger,
): (envelope: JobEnvelope) => Promise<void> {
  return async (envelope: JobEnvelope): Promise<void> => {
    const { first } = await deliveries.recordDelivery({
      jobId: envelope.jobId,
      organizationId: envelope.organizationId,
      eventType: envelope.type,
    });
    if (!first) {
      logger.warn(
        {
          operation: "worker.event",
          jobId: envelope.jobId,
          requestId: envelope.requestId,
          organizationId: envelope.organizationId,
          type: envelope.type,
        },
        "Duplicate delivery; sweeping pending executions only",
      );
      await sweepDuplicate(envelope, executor);
      return;
    }

    const parsed = dealStageChangedEventSchema.safeParse(envelope.payload);
    if (!parsed.success) {
      // Retrying cannot repair a payload that was corrupt at publish time.
      throw new PermanentError("deal.stage_changed payload failed contract validation");
    }
    const event = parsed.data;
    if (event.organizationId !== envelope.organizationId) {
      throw new PermanentError("deal.stage_changed organizationId mismatches the envelope");
    }

    await evaluateDealStageChanged(envelope, event, automations, logger);
    await executor.executeDue(
      envelope.organizationId,
      envelope.jobId,
      event.dealId,
      envelope.requestId,
    );

    logger.info(
      {
        operation: "worker.event",
        jobId: envelope.jobId,
        requestId: envelope.requestId,
        organizationId: event.organizationId,
        type: envelope.type,
        dealId: event.dealId,
        pipelineId: event.pipelineId,
        fromStageId: event.fromStageId,
        toStageId: event.toStageId,
        fromStageType: event.fromStageType,
        toStageType: event.toStageType,
        actorId: event.actorId,
        dealVersion: event.dealVersion,
        occurredAt: event.occurredAt,
      },
      "Handled deal.stage_changed",
    );
  };
}
