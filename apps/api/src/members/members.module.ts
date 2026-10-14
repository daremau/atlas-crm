import { Module } from "@nestjs/common";
import { MembershipModule } from "../organizations/membership/membership.module.js";
import { MembersController } from "./members.controller.js";
import { MembersRepository } from "./members.repository.js";
import { MembersService } from "./members.service.js";

@Module({
  imports: [MembershipModule],
  controllers: [MembersController],
  providers: [MembersService, MembersRepository],
})
export class MembersModule {}
