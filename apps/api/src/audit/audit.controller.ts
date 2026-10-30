import { Controller, Get, Param, Query } from "@nestjs/common";
import { auditListQuerySchema } from "@atlas/contracts";
import type { AuditListQuery, AuditPage } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { AuditService } from "./audit.service.js";

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`. Only
// OWNER/ADMIN/MANAGER hold `audit.read` (SALES_REP gets 403); outsiders get 404 (D-025). The
// route audit and the endpoint x role matrix keep this honest.
@Controller("organizations/:orgId/audit-events")
@OrgScoped()
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequireCapability("audit.read")
  listAuditEvents(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(auditListQuerySchema)) query: AuditListQuery,
  ): Promise<AuditPage> {
    return this.audit.list(user, orgId, query);
  }
}
