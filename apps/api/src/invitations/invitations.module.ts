import { Module } from "@nestjs/common";
import { MembershipModule } from "../organizations/membership/membership.module.js";
import { InvitationsController, OrgInvitationsController } from "./invitations.controller.js";
import { InvitationsRepository } from "./invitations.repository.js";
import { InvitationsService } from "./invitations.service.js";

@Module({
  imports: [MembershipModule],
  controllers: [OrgInvitationsController, InvitationsController],
  providers: [InvitationsService, InvitationsRepository],
})
export class InvitationsModule {}
