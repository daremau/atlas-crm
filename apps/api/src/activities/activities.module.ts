import { Module } from "@nestjs/common";
import { MembershipModule } from "../organizations/membership/membership.module.js";
import { ActivitiesController } from "./activities.controller.js";
import { ActivitiesRepository } from "./activities.repository.js";
import { ActivitiesService } from "./activities.service.js";

@Module({
  imports: [MembershipModule],
  controllers: [ActivitiesController],
  providers: [ActivitiesService, ActivitiesRepository],
})
export class ActivitiesModule {}
