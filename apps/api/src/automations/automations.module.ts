import { Module } from "@nestjs/common";
import { MembershipModule } from "../organizations/membership/membership.module.js";
import { AutomationsController } from "./automations.controller.js";
import { AutomationsRepository } from "./automations.repository.js";
import { AutomationsService } from "./automations.service.js";

@Module({
  imports: [MembershipModule],
  controllers: [AutomationsController],
  providers: [AutomationsService, AutomationsRepository],
})
export class AutomationsModule {}
