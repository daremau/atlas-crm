import { Module } from "@nestjs/common";
import type { ApiConfig } from "@atlas/config";
import { JOB_QUEUE } from "@atlas/queue";
import { BullMQJobQueue } from "@atlas/queue";
import { API_CONFIG } from "../config/config.tokens.js";
import { OutboxDispatcher } from "./outbox-dispatcher.js";
import { OutboxRepository } from "./outbox.repository.js";
import { OutboxServiceRoleClient } from "./service-role-client.js";

/**
 * Transactional outbox dispatcher (CRM-035, D-077). No controller: nothing here answers HTTP.
 * The service-role client is confined to this module (D-009). The loop starts explicitly from
 * `main.ts`, so tests booting `AppModule` never tick.
 */
@Module({
  providers: [
    OutboxServiceRoleClient,
    OutboxRepository,
    OutboxDispatcher,
    {
      provide: JOB_QUEUE,
      useFactory: (config: ApiConfig) => new BullMQJobQueue({ redisUrl: config.redisUrl }),
      inject: [API_CONFIG],
    },
  ],
})
export class OutboxModule {}
