import { Module } from "@nestjs/common";
import { CapabilityGuard } from "./capability.guard.js";
import { MembershipRepository } from "./membership.repository.js";
import { OrganizationMembershipGuard } from "./organization-membership.guard.js";

/** Guards and repository behind `@OrgScoped()`; import it into every module with scoped routes. */
@Module({
  providers: [MembershipRepository, OrganizationMembershipGuard, CapabilityGuard],
  exports: [MembershipRepository, OrganizationMembershipGuard, CapabilityGuard],
})
export class MembershipModule {}
