import { Module } from "@nestjs/common";
import { MembershipModule } from "../organizations/membership/membership.module.js";
import { PipelinesController } from "./pipelines.controller.js";
import { PipelinesRepository } from "./pipelines.repository.js";
import { PipelinesService } from "./pipelines.service.js";

@Module({
  imports: [MembershipModule],
  controllers: [PipelinesController],
  providers: [PipelinesService, PipelinesRepository],
})
export class PipelinesModule {}
