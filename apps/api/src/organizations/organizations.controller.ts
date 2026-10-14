import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { createOrganizationRequestSchema, pageQuerySchema } from "@atlas/contracts";
import type { CreateOrganizationRequest, Organization, Page, PageQuery } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "./membership/org-scoped.decorator.js";
import { RequireCapability } from "./membership/require-capability.decorator.js";
import { OrganizationsService } from "./organizations.service.js";

// `GET :orgId` is organization-scoped: the membership guard answers 404 for non-members (D-025,
// D-032). The list and create routes are not scoped to one organization.
@Controller("organizations")
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  list(
    @CurrentUser() user: RequestUser,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ): Promise<Page<Organization>> {
    return this.organizations.list(user, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(createOrganizationRequestSchema)) body: CreateOrganizationRequest,
  ): Promise<Organization> {
    return this.organizations.create(user, body);
  }

  @Get(":orgId")
  @OrgScoped()
  @RequireCapability("organization.read")
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId", new ZodValidationPipe(z.uuid())) orgId: string,
  ): Promise<Organization> {
    return this.organizations.get(user, orgId);
  }
}
