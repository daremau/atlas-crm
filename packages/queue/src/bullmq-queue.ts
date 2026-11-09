import { Queue, UnrecoverableError, Worker } from "bullmq";
import type { Job } from "bullmq";
import { Redis } from "ioredis";
import type { JobEnvelope, QueueName } from "@atlas/contracts";
import { jobEnvelopeSchema } from "@atlas/contracts";
import type { ConsumeOptions, JobConsumer, JobHandler, JobQueue, PublishOptions } from "./queue.js";
import { PermanentError } from "./queue.js";

export const DEFAULT_ATTEMPTS = 5;
const BACKOFF_DELAY_MS = 1000;
const REMOVE_ON_COMPLETE = 100;
const REMOVE_ON_FAIL = 1000;
/** Jobs processed concurrently per queue unless the consumer overrides it. */
export const DEFAULT_CONCURRENCY = 5;
/** A publish slower than this is treated as a down Redis (default 10s). */
export const DEFAULT_PUBLISH_TIMEOUT_MS = 10_000;

export interface BullMQJobQueueOptions {
  redisUrl: string;
  publishTimeoutMs?: number;
  /**
   * BullMQ key prefix (CRM-038): isolates a keyspace on shared Redis. Production uses the
   * default; integration suites pass their own so parallel consumers never steal each
   * other's jobs.
   */
  prefix?: string;
}

/**
 * BullMQ adapter (CRM-036): one BullMQ `Queue` per queue name on a shared ioredis connection.
 * `maxRetriesPerRequest: null` is a BullMQ hard requirement (it uses Lua scripts that must not
 * be retried mid-flight). Retries use exponential backoff (1s, 2s, 4s, …); completed/failed sets
 * are bounded so Redis cannot grow without limit. The envelope's `jobId` becomes BullMQ's job
 * id: re-adding a still-pending job with the same id returns the existing one instead of
 * queueing a duplicate (safe with idempotent consumers, which at-least-once delivery requires
 * anyway).
 */
export class BullMQJobQueue implements JobQueue {
  private readonly connection: Redis;
  private readonly queues: Record<QueueName, Queue>;
  private readonly publishTimeoutMs: number;
  private readonly prefix: string | undefined;
  private closed = false;

  constructor(options: BullMQJobQueueOptions) {
    // `maxRetriesPerRequest: null` is a BullMQ hard requirement (Lua scripts must not be
    // retried mid-flight). `enableOfflineQueue: false` fails commands fast once disconnected;
    // the publish timeout below additionally bounds the initial-connect wait, which BullMQ
    // otherwise rides out internally. Reconnect retries stay at the ioredis default (forever
    // with backoff), so a restarted Redis is picked back up.
    this.connection = new Redis(options.redisUrl, {
      maxRetriesPerRequest: null,
      enableOfflineQueue: false,
    });
    this.publishTimeoutMs = options.publishTimeoutMs ?? DEFAULT_PUBLISH_TIMEOUT_MS;
    const prefix = options.prefix;
    const make = (name: QueueName): Queue =>
      new Queue(name, { connection: this.connection, ...(prefix === undefined ? {} : { prefix }) });
    // `Record<QueueName, Queue>`: adding a queue name to the contract without wiring it here
    // fails the build.
    this.queues = {
      imports: make("imports"),
      "domain-events": make("domain-events"),
      maintenance: make("maintenance"),
    };
    this.prefix = prefix;
  }

  async publish(queue: QueueName, envelope: JobEnvelope, options?: PublishOptions): Promise<void> {
    if (this.closed) throw new Error("JobQueue is closed");
    const attempts = options?.attempts ?? DEFAULT_ATTEMPTS;
    // Bounded publish: a wedged Redis must surface as a failed attempt (with dispatcher
    // backoff) rather than stall the dispatch loop forever. The loser is silenced: a late
    // success after the timeout is harmless under at-least-once delivery with idempotent
    // consumers.
    const pending = this.queues[queue].add(envelope.type, envelope, {
      jobId: envelope.jobId,
      attempts,
      backoff: { type: "exponential", delay: BACKOFF_DELAY_MS },
      removeOnComplete: REMOVE_ON_COMPLETE,
      removeOnFail: REMOVE_ON_FAIL,
    });
    // Silences the loser of the race below: a late success is harmless, and a late
    // failure is already recorded through the timeout error.
    void pending.catch(() => undefined);
    const timeoutMs = this.publishTimeoutMs;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Publish to ${queue} timed out after ${String(timeoutMs)}ms`));
          }, timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(Object.values(this.queues).map((queue) => queue.close()));
    this.connection.disconnect();
  }

  async consume(
    queue: QueueName,
    handler: JobHandler,
    options?: ConsumeOptions,
  ): Promise<JobConsumer> {
    if (this.closed) throw new Error("JobQueue is closed");
    const prefix = this.prefix;
    const worker = new Worker<JobEnvelope>(
      queue,
      (job: Job<JobEnvelope>) => this.run(job, handler),
      {
        connection: this.connection.duplicate(),
        concurrency: options?.concurrency ?? DEFAULT_CONCURRENCY,
        ...(prefix === undefined ? {} : { prefix }),
      },
    );
    await worker.waitUntilReady();
    return {
      close: () => worker.close(),
    };
  }

  /**
   * One delivery: the envelope is re-validated at the boundary (a corrupt row in Redis must
   * not poison the handler — `UnrecoverableError` skips retries because retrying cannot fix
   * it). A handler throw is an ordinary failure: BullMQ retries it under the job's
   * attempts/backoff, unless it is a `PermanentError`, which also skips retries.
   */
  private async run(job: Job<JobEnvelope>, handler: JobHandler): Promise<void> {
    const parsed = jobEnvelopeSchema.safeParse(job.data);
    if (!parsed.success) {
      throw new UnrecoverableError("Job envelope failed contract validation");
    }
    try {
      await handler(parsed.data);
    } catch (error) {
      if (error instanceof PermanentError) {
        throw new UnrecoverableError(error.message);
      }
      throw error;
    }
  }
}
