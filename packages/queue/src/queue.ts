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

  /**
   * Starts consuming one queue (CRM-037). Every delivery is a contract `JobEnvelope`; the
   * handler runs it, and a throw means "retry me" under the job's attempts/backoff. The
   * returned consumer's `close()` drains active jobs before resolving.
   */
  consume(queue: QueueName, handler: JobHandler, options?: ConsumeOptions): Promise<JobConsumer>;
}

export interface PublishOptions {
  /** Total delivery attempts including the first (adapter default when omitted). */
  attempts?: number;
}

/** Runs one delivered envelope. Throw to retry under the job's attempts/backoff. */
export type JobHandler = (envelope: JobEnvelope) => Promise<void>;

/**
 * A handler throws this when the delivery can never succeed (CRM-038): corrupt payloads,
 * tenant mismatches, unknown invariants. Retrying cannot fix them, so the adapter fails the
 * job without consuming its attempts. Domain code throws this instead of importing BullMQ.
 */
export class PermanentError extends Error {
  override readonly name = "PermanentError";
}

export interface ConsumeOptions {
  /** Jobs processed concurrently on this queue (adapter default when omitted). */
  concurrency?: number;
}

export interface JobConsumer {
  /** Stops fetching and resolves once the active jobs have finished. */
  close(): Promise<void>;
}
