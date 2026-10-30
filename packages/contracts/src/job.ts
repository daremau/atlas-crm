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
