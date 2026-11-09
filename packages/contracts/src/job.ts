import { z } from "zod";

/**
 * Job envelope (CRM-036): every job published through `JobQueue`, on every queue, carries this.
 * `jobId` is the idempotency key (the outbox row id for domain events); `organizationId` scopes
 * every consumer query; `type` names the handler (e.g. `deal.stage_changed`, `import.contacts`).
 */
export const QUEUE_NAMES = ["imports", "domain-events", "maintenance"] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

export const jobEnvelopeSchema = z.object({
  jobId: z.uuid(),
  requestId: z.string().min(1).max(128),
  organizationId: z.uuid(),
  type: z.string().trim().min(1).max(100),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime({ offset: true }),
});

export type JobEnvelope = z.infer<typeof jobEnvelopeSchema>;

/** The outbox columns the envelope is built from (CRM-038). */
export interface OutboxRow {
  id: string;
  organization_id: string;
  event_type: string;
  payload: unknown;
}

/**
 * Builds the queue envelope for one outbox row (CRM-038): the single source for the shape,
 * used by the API dispatcher and mirrored by nothing else. Throws on a row that cannot form
 * a valid envelope (the dispatcher's per-row catch burns an attempt for it, like any publish
 * failure).
 */
export function outboxRowToEnvelope(row: OutboxRow, requestId: string): JobEnvelope {
  return jobEnvelopeSchema.parse({
    jobId: row.id,
    requestId,
    organizationId: row.organization_id,
    type: row.event_type,
    payload: row.payload,
    createdAt: new Date().toISOString(),
  });
}
