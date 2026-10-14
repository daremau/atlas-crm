import { applyDecorators, UseGuards } from "@nestjs/common";
import { CapabilityGuard } from "./capability.guard.js";
import { OrganizationMembershipGuard } from "./organization-membership.guard.js";

/**
 * Marks a controller or handler as organization-scoped (route has `:orgId`): the caller must be a
 * member (404 otherwise) and every handler must declare `@RequireCapability(...)` (403 otherwise).
 */
export const OrgScoped = (): MethodDecorator & ClassDecorator =>
  applyDecorators(UseGuards(OrganizationMembershipGuard, CapabilityGuard));
