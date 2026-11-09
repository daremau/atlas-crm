import { Module } from "@nestjs/common";
import { MembershipModule } from "../organizations/membership/membership.module.js";
import { QueueModule } from "../queue/queue.module.js";
import { ImportsController } from "./imports.controller.js";
import { ImportsRepository } from "./imports.repository.js";
import { ImportsService } from "./imports.service.js";

@Module({
  imports: [MembershipModule, QueueModule],
  controllers: [ImportsController],
  providers: [ImportsService, ImportsRepository],
})
export class ImportsModule {}
