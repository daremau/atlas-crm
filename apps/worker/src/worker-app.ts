import { QUEUE_NAMES } from "@atlas/contracts";
import type { Logger } from "@atlas/logger";
import type { WorkerConfig } from "@atlas/config";
import { BullMQJobQueue } from "@atlas/queue";
import type { JobQueue } from "@atlas/queue";
import { dispatchJob } from "./dispatcher.js";
import type { HandlerRegistry } from "./dispatcher.js";

/** A worker that never connected to Redis must fail fast, not hang the boot forever. */
export const DEFAULT_STARTUP_TIMEOUT_MS = 10_000;

export interface WorkerApp {
  /** Drains in-flight jobs, then closes every connection. Idempotent. */
  shutdown(): Promise<void>;
}

export interface StartWorkerAppDeps {
  logger: Logger;
  /** Defaults to a real `BullMQJobQueue` on the configured Redis. */
  queue?: JobQueue;
  /** Empty until CRM-038 registers domain handlers; unknown types ack with a warning. */
  handlers?: HandlerRegistry;
  /** Bound on connecting to Redis during boot. */
  startupTimeoutMs?: number;
}

/**
 * Boots one consumer per queue through the `JobQueue` interface (CRM-037). All queues share
 * one dispatch function, so every job is logged with its `requestId`/`organizationId`
 * whatever the queue. Shutdown drains: each consumer's `close()` resolves only once its
 * active jobs have finished, so SIGTERM never drops an in-flight job.
 */
export async function startWorkerApp(
  config: WorkerConfig,
  deps: StartWorkerAppDeps,
): Promise<WorkerApp> {
  const { logger, queue = new BullMQJobQueue({ redisUrl: config.redisUrl }) } = deps;
  const handlers = deps.handlers ?? {};
  const timeoutMs = deps.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;

  const started = await withTimeout(
    Promise.all(
      QUEUE_NAMES.map((queueName) =>
        queue.consume(queueName, (envelope) => dispatchJob(handlers, logger, queueName, envelope)),
      ),
    ),
    timeoutMs,
  );

  logger.info({ operation: "worker.start", queues: [...QUEUE_NAMES] }, "Worker started");

  let stopped = false;
  return {
    async shutdown(): Promise<void> {
      if (stopped) return;
      stopped = true;
      logger.info({ operation: "worker.stop" }, "Worker stopping; draining in-flight jobs");
      await Promise.all(started.map((consumer) => consumer.close()));
      await queue.close();
      logger.info({ operation: "worker.stop" }, "Worker stopped");
    },
  };
}

async function withTimeout<T>(pending: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Worker startup timed out after ${String(timeoutMs)}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
