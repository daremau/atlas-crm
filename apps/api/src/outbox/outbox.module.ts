import { Module } from "@nestjs/common";
import { QueueModule } from "../queue/queue.module.js";
import { OutboxDispatcher } from "./outbox-dispatcher.js";
import { OutboxRepository } from "./outbox.repository.js";
import { OutboxServiceRoleClient } from "./service-role-client.js";

/**
 * Transactional outbox dispatcher (CRM-035, D-077). No controller: nothing here answers HTTP.
 * The service-role client is confined to this module (D-009). The loop starts explicitly from
 * `main.ts`, so tests booting `AppModule` never tick. Publishes through the shared QueueModule.
 */
@Module({
  imports: [QueueModule],
  providers: [OutboxServiceRoleClient, OutboxRepository, OutboxDispatcher],
})
export class OutboxModule {}
