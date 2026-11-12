import type { Logger } from "@atlas/logger";
import type { JobEnvelope, QueueName } from "@atlas/contracts";
import { createMetrics, extractTraceContext, withSpan } from "@atlas/tracing";
import type { AtlasMetrics } from "@atlas/tracing";

/** Runs one envelope of a known `type`. Throw to retry under the job's attempts/backoff. */
export type HandlerFn = (envelope: JobEnvelope) => Promise<void>;

/**
 * Handler per job `type`. Empty until CRM-038 registers `deal.stage_changed`; unknown types
 * are acknowledged with a warning (see `dispatchJob`) so the worker never poison-loops on a
 * type it does not know yet.
 */
export type HandlerRegistry = Readonly<Record<string, HandlerFn>>;

function baseFields(queue: QueueName, envelope: JobEnvelope) {
  return {
    operation: "worker.job",
    queue,
    jobId: envelope.jobId,
    requestId: envelope.requestId,
    organizationId: envelope.organizationId,
    type: envelope.type,
  };
}

/**
 * Routes one delivery to its handler with structured logs. Unknown types are acknowledged
 * (not retried): with no handler registered, retrying could never succeed and would burn all
 * attempts on every such job. A handler throw propagates so BullMQ retries it.
 *
 * Every handled delivery runs inside a span that continues the trace from the envelope
 * (CRM-063): the API injects the HTTP request's context at publish time (directly, or via the
 * outbox row), and the worker picks it up here — one trace spans the queue boundary.
 */
export async function dispatchJob(
  registry: HandlerRegistry,
  logger: Logger,
  queue: QueueName,
  envelope: JobEnvelope,
  jobMetrics: AtlasMetrics = createMetrics(),
): Promise<void> {
  const base = baseFields(queue, envelope);
  const handler = registry[envelope.type];
  if (handler === undefined) {
    logger.warn(base, "No handler for job type; acknowledging without retry");
    return;
  }
  jobMetrics.jobsStarted.add(1, { queue, type: envelope.type });
  const parent = extractTraceContext(envelope.traceparent);
  await withSpan(
    `job.${envelope.type}`,
    {
      operation: base.operation,
      queue: base.queue,
      jobId: base.jobId,
      requestId: base.requestId,
      organizationId: base.organizationId,
      type: base.type,
    },
    async () => {
      const startedAt = Date.now();
      logger.info(base, "Job started");
      try {
        await handler(envelope);
      } catch (error) {
        jobMetrics.jobsFailed.add(1, { queue, type: envelope.type });
        jobMetrics.jobDuration.record(Date.now() - startedAt, { queue, type: envelope.type });
        logger.warn({ ...base, durationMs: Date.now() - startedAt, err: error }, "Job failed");
        throw error;
      }
      jobMetrics.jobsCompleted.add(1, { queue, type: envelope.type });
      jobMetrics.jobDuration.record(Date.now() - startedAt, { queue, type: envelope.type });
      logger.info({ ...base, durationMs: Date.now() - startedAt }, "Job completed");
    },
    parent,
  );
}
