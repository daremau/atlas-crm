import { Controller, Get, Param, Query } from "@nestjs/common";
import { z } from "zod";
import { pageQuerySchema } from "@atlas/contracts";
import type { Page, PageQuery, Pipeline } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { PipelinesService } from "./pipelines.service.js";

// Read-only (D-050): any member may read, so both routes need `organization.read`.
@Controller("organizations/:orgId/pipelines")
@OrgScoped()
export class PipelinesController {
  constructor(private readonly pipelines: PipelinesService) {}

  @Get()
  @RequireCapability("organization.read")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ): Promise<Page<Pipeline>> {
    return this.pipelines.list(user, orgId, query);
  }

  @Get(":pipelineId")
  @RequireCapability("organization.read")
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("pipelineId", new ZodValidationPipe(z.uuid())) pipelineId: string,
  ): Promise<Pipeline> {
    return this.pipelines.get(user, orgId, pipelineId);
  }
}
