import { z } from "zod";

/**
 * Job envelope (CRM-036): every job published through `JobQueue`, on every queue, carries this.
 * `jobId` is the idempotency key (the outbox row id for domain events); `organizationId` scopes
 * every consumer query; `type` names the handler (e.g. `deal.stage_changed`, `import.contacts`).
 */
export const QUEUE_NAMES = ["imports", "domain-events", "maintenance"] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

/**
 * W3C trace-context header value (`00-<trace-id>-<span-id>-<flags>`), injected by the API
 * when a span is active (CRM-063) and propagated through the outbox row. The worker continues
 * the trace from it; absent when no SDK is initialized (tests, older rows).
 */
export const traceparentSchema = z.string().regex(/^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/);

export const jobEnvelopeSchema = z.object({
  jobId: z.uuid(),
  requestId: z.string().min(1).max(128),
  organizationId: z.uuid(),
  type: z.string().trim().min(1).max(100),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime({ offset: true }),
  traceparent: traceparentSchema.nullish(),
});

export type JobEnvelope = z.infer<typeof jobEnvelopeSchema>;

/** The outbox columns the envelope is built from (CRM-038). */
export interface OutboxRow {
  id: string;
  organization_id: string;
  event_type: string;
  payload: unknown;
  traceparent?: string | null;
}

/**
 * Builds the queue envelope for one outbox row (CRM-038): the single source for the shape,
 * used by the API dispatcher and mirrored by nothing else. Throws on a row that cannot form
 * a valid envelope (the dispatcher's per-row catch burns an attempt for it, like any publish
 * failure).
 */
export function outboxRowToEnvelope(
  row: OutboxRow,
  requestId: string,
  traceparent?: string | null,
): JobEnvelope {
  return jobEnvelopeSchema.parse({
    jobId: row.id,
    requestId,
    organizationId: row.organization_id,
    type: row.event_type,
    payload: row.payload,
    createdAt: new Date().toISOString(),
    ...(traceparent === undefined || traceparent === null ? {} : { traceparent }),
  });
}
