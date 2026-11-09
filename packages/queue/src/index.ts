export type { JobQueue, PublishOptions } from "./queue.js";
/** DI token for the `JobQueue` interface (interfaces vanish at runtime). */
export const JOB_QUEUE: unique symbol = Symbol("JobQueue");
export { BullMQJobQueue, DEFAULT_ATTEMPTS } from "./bullmq-queue.js";
export type { BullMQJobQueueOptions } from "./bullmq-queue.js";
