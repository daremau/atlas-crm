import { Module } from "@nestjs/common";
import { MembershipModule } from "../organizations/membership/membership.module.js";
import { DealsController } from "./deals.controller.js";
import { DealsRepository } from "./deals.repository.js";
import { DealsService } from "./deals.service.js";

@Module({
  imports: [MembershipModule],
  controllers: [DealsController],
  providers: [DealsService, DealsRepository],
})
export class DealsModule {}
