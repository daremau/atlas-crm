import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type { JobEnvelope, QueueName } from "@atlas/contracts";
import type { JobQueue, PublishOptions } from "./queue.js";

export const DEFAULT_ATTEMPTS = 5;
const BACKOFF_DELAY_MS = 1000;
const REMOVE_ON_COMPLETE = 100;
const REMOVE_ON_FAIL = 1000;

export interface BullMQJobQueueOptions {
  redisUrl: string;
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
  private closed = false;

  constructor(options: BullMQJobQueueOptions) {
    this.connection = new Redis(options.redisUrl, { maxRetriesPerRequest: null });
    const make = (name: QueueName): Queue => new Queue(name, { connection: this.connection });
    // `Record<QueueName, Queue>`: adding a queue name to the contract without wiring it here
    // fails the build.
    this.queues = {
      imports: make("imports"),
      "domain-events": make("domain-events"),
      maintenance: make("maintenance"),
    };
  }

  async publish(queue: QueueName, envelope: JobEnvelope, options?: PublishOptions): Promise<void> {
    if (this.closed) throw new Error("JobQueue is closed");
    const attempts = options?.attempts ?? DEFAULT_ATTEMPTS;
    await this.queues[queue].add(envelope.type, envelope, {
      jobId: envelope.jobId,
      attempts,
      backoff: { type: "exponential", delay: BACKOFF_DELAY_MS },
      removeOnComplete: REMOVE_ON_COMPLETE,
      removeOnFail: REMOVE_ON_FAIL,
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(Object.values(this.queues).map((queue) => queue.close()));
    this.connection.disconnect();
  }
}
