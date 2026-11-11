import { Controller, Get, Param } from "@nestjs/common";
import type { Dashboard } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RateLimit } from "../rate-limit/rate-limit.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { DashboardService } from "./dashboard.service.js";

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`. Every role
// holds `organization.read`, so every member sees the dashboard; outsiders get 404 (D-025),
// exactly as for an unknown organization. The route audit and the endpoint x role matrix keep
// this honest.
@Controller("organizations/:orgId/dashboard")
@OrgScoped()
@RateLimit({ limit: 60, windowSec: 60 })
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequireCapability("organization.read")
  getDashboard(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
  ): Promise<Dashboard> {
    return this.dashboard.get(user, orgId);
  }
}
