import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { createOrganizationRequestSchema, pageQuerySchema } from "@atlas/contracts";
import type { CreateOrganizationRequest, Organization, Page, PageQuery } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrganizationsService } from "./organizations.service.js";

// Org selection here is by id for the caller's own organizations only; membership is enforced by
// RLS in the repository (non-members get 404, D-025). CRM-014 adds the guard for org-scoped routes.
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
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId", new ZodValidationPipe(z.uuid())) orgId: string,
  ): Promise<Organization> {
    return this.organizations.get(user, orgId);
  }
}
