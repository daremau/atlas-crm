export type { ConsumeOptions, JobConsumer, JobHandler, JobQueue, PublishOptions } from "./queue.js";
export { PermanentError } from "./queue.js";
/** DI token for the `JobQueue` interface (interfaces vanish at runtime). */
export const JOB_QUEUE: unique symbol = Symbol("JobQueue");
export { BullMQJobQueue, DEFAULT_ATTEMPTS, DEFAULT_CONCURRENCY } from "./bullmq-queue.js";
export type { BullMQJobQueueOptions } from "./bullmq-queue.js";
