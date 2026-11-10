import type { Logger } from "@atlas/logger";
import type { JobEnvelope } from "@atlas/contracts";
import { dealStageChangedEventSchema } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import type { EventDeliveryRepository } from "./deliveries.js";
import type { AutomationRepository } from "../automations/repository.js";
import { evaluateDealStageChanged } from "../automations/evaluator.js";

/**
 * `deal.stage_changed` consumer (CRM-038): idempotent on the outbox id (`jobId`, D-058).
 * The delivery is recorded before anything else; a redelivery finds the row and acknowledges
 * without a second side effect. After validation, enabled automation rules are evaluated
 * (CRM-051) and matches recorded as PENDING executions; performing them is CRM-053.
 */
export function makeDealStageChangedHandler(
  deliveries: EventDeliveryRepository,
  automations: AutomationRepository,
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
        "Duplicate delivery; already handled",
      );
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
