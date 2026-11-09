import type { JobEnvelope, QueueName } from "@atlas/contracts";

/**
 * Queue abstraction (CRM-036). Domain code (the outbox dispatcher in CRM-035, workers in
 * CRM-037) publishes through this interface; BullMQ is the first adapter. Every job carries the
 * contract envelope, so consumers always know the idempotency key (`jobId`), the tenant
 * (`organizationId`) and the handler (`type`).
 */
export interface JobQueue {
  /**
   * Enqueues one job. `options.attempts` overrides the adapter default for this job; delivery is
   * at-least-once either way, so consumers must be idempotent on `jobId`.
   */
  publish(queue: QueueName, envelope: JobEnvelope, options?: PublishOptions): Promise<void>;

  /**
   * Graceful shutdown: stops accepting new jobs and closes every connection. In-flight
   * deliveries already handed to Redis stay queued (BullMQ keeps them); worker-side draining of
   * active jobs is the consumer's job (CRM-037).
   */
  close(): Promise<void>;
}

export interface PublishOptions {
  /** Total delivery attempts including the first (adapter default when omitted). */
  attempts?: number;
}
