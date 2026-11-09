import type { Logger } from "@atlas/logger";
import type { JobEnvelope } from "@atlas/contracts";
import { dealStageChangedEventSchema } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import type { EventDeliveryRepository } from "./deliveries.js";

/**
 * `deal.stage_changed` consumer (CRM-038): idempotent on the outbox id (`jobId`, D-058).
 * The delivery is recorded before anything else; a redelivery finds the row and acknowledges
 * without a second side effect. Until automations attach (CRM-051+), the side effect is the
 * structured handling log — the observable proof the event was consumed.
 */
export function makeDealStageChangedHandler(
  deliveries: EventDeliveryRepository,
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
