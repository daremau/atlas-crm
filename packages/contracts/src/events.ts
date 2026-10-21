import { z } from "zod";
import { STAGE_TYPES } from "./pipeline.js";

/**
 * Domain events written to `outbox_events` in the business transaction (D-058). The payload is
 * built in SQL (`move_deal_to_stage`) and parsed here by consumers; an integration test parses a
 * real outbox row so the two cannot drift. The outbox row `id` is the idempotency key for
 * consumers (CRM-038, CRM-052), not a field of the payload.
 */
export const DOMAIN_EVENT_TYPES = ["deal.stage_changed"] as const;
export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[number];

/** `deal.stage_changed`, schema version 1. Never contains the deal's amount or description. */
export const dealStageChangedEventSchema = z.strictObject({
  schemaVersion: z.literal(1),
  organizationId: z.uuid(),
  dealId: z.uuid(),
  pipelineId: z.uuid(),
  fromStageId: z.uuid(),
  toStageId: z.uuid(),
  fromStageType: z.enum(STAGE_TYPES),
  toStageType: z.enum(STAGE_TYPES),
  actorId: z.uuid(),
  dealVersion: z.number().int().positive(),
  occurredAt: z.iso.datetime({ offset: true }),
});

export type DealStageChangedEvent = z.infer<typeof dealStageChangedEventSchema>;
