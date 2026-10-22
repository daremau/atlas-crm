import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from "@nestjs/common";
import { activityListQuerySchema, createActivityRequestSchema } from "@atlas/contracts";
import type { Activity, ActivityListQuery, CreateActivityRequest, Page } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { ActivitiesService } from "./activities.service.js";

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`. Activities are
// an append-only log (D-061): create and list only.
@Controller("organizations/:orgId/activities")
@OrgScoped()
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Get()
  @RequireCapability("activities.read")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(activityListQuerySchema)) query: ActivityListQuery,
  ): Promise<Page<Activity>> {
    return this.activities.list(user, orgId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireCapability("activities.write")
  create(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Body(new ZodValidationPipe(createActivityRequestSchema)) body: CreateActivityRequest,
  ): Promise<Activity> {
    return this.activities.create(user, orgId, body);
  }
}
