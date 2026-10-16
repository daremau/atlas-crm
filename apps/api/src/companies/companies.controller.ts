import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { z } from "zod";
import {
  archiveCompanyRequestSchema,
  companyListQuerySchema,
  createCompanyRequestSchema,
  updateCompanyRequestSchema,
} from "@atlas/contracts";
import type {
  ArchiveCompanyRequest,
  Company,
  CompanyListQuery,
  CreateCompanyRequest,
  Page,
  UpdateCompanyRequest,
} from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { CompaniesService } from "./companies.service.js";

const companyIdPipe = new ZodValidationPipe(z.uuid());

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`. Every handler
// declares its capability; the route audit and the endpoint x role matrix keep that honest.
@Controller("organizations/:orgId/companies")
@OrgScoped()
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  @RequireCapability("companies.read")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(companyListQuerySchema)) query: CompanyListQuery,
  ): Promise<Page<Company>> {
    return this.companies.list(user, orgId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireCapability("companies.write")
  create(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Body(new ZodValidationPipe(createCompanyRequestSchema)) body: CreateCompanyRequest,
  ): Promise<Company> {
    return this.companies.create(user, orgId, body);
  }

  @Get(":companyId")
  @RequireCapability("companies.read")
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("companyId", companyIdPipe) companyId: string,
  ): Promise<Company> {
    return this.companies.get(user, orgId, companyId);
  }

  @Patch(":companyId")
  @RequireCapability("companies.write")
  update(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("companyId", companyIdPipe) companyId: string,
    @Body(new ZodValidationPipe(updateCompanyRequestSchema)) body: UpdateCompanyRequest,
  ): Promise<Company> {
    return this.companies.update(user, orgId, companyId, body);
  }

  @Post(":companyId/archive")
  @HttpCode(HttpStatus.OK)
  @RequireCapability("companies.write")
  archive(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("companyId", companyIdPipe) companyId: string,
    @Body(new ZodValidationPipe(archiveCompanyRequestSchema)) body: ArchiveCompanyRequest,
  ): Promise<Company> {
    return this.companies.archive(user, orgId, companyId, body);
  }

  @Post(":companyId/unarchive")
  @HttpCode(HttpStatus.OK)
  @RequireCapability("companies.write")
  unarchive(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("companyId", companyIdPipe) companyId: string,
    @Body(new ZodValidationPipe(archiveCompanyRequestSchema)) body: ArchiveCompanyRequest,
  ): Promise<Company> {
    return this.companies.unarchive(user, orgId, companyId, body);
  }
}
