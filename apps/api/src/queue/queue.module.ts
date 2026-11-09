import { Module } from "@nestjs/common";
import type { ApiConfig } from "@atlas/config";
import { BullMQJobQueue, JOB_QUEUE } from "@atlas/queue";
import { API_CONFIG } from "../config/config.tokens.js";

/**
 * The app's single `JobQueue` adapter (CRM-036). The outbox dispatcher (CRM-035) and the import
 * API (CRM-040) both publish through it; importing this module shares one adapter (and its
 * connections) rather than creating one per feature. Nothing here starts a consumer.
 */
@Module({
  providers: [
    {
      provide: JOB_QUEUE,
      useFactory: (config: ApiConfig) => new BullMQJobQueue({ redisUrl: config.redisUrl }),
      inject: [API_CONFIG],
    },
  ],
  exports: [JOB_QUEUE],
})
export class QueueModule {}
