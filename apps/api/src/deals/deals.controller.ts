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
  Req,
} from "@nestjs/common";
import { z } from "zod";
import {
  archiveDealRequestSchema,
  createDealRequestSchema,
  dealListQuerySchema,
  moveDealRequestSchema,
  updateDealRequestSchema,
} from "@atlas/contracts";
import type {
  ArchiveDealRequest,
  CreateDealRequest,
  Deal,
  DealListQuery,
  MoveDealRequest,
  Page,
  Role,
  UpdateDealRequest,
} from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import type { Request } from "express";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { getRequestId } from "../common/request-id/request-id.js";
import { CurrentMembership } from "../organizations/membership/current-membership.decorator.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { DealsService } from "./deals.service.js";

const dealIdPipe = new ZodValidationPipe(z.uuid());

/**
 * Writes accept EITHER capability (D-054): the guard admits `deals.write.all` and `deals.write.own`
 * callers, and the service then applies the ownership rule to the loaded deal.
 */
const WRITE = ["deals.write.all", "deals.write.own"] as const;

interface Membership {
  organizationId: string;
  role: Role;
}

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`. Every handler
// declares its capability; the route audit and the endpoint x role matrix keep that honest.
@Controller("organizations/:orgId/deals")
@OrgScoped()
export class DealsController {
  constructor(private readonly deals: DealsService) {}

  @Get()
  @RequireCapability("deals.read.all")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(dealListQuerySchema)) query: DealListQuery,
  ): Promise<Page<Deal>> {
    return this.deals.list(user, orgId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireCapability(WRITE)
  create(
    @CurrentUser() user: RequestUser,
    @CurrentMembership() membership: Membership,
    @Param("orgId") orgId: string,
    @Body(new ZodValidationPipe(createDealRequestSchema)) body: CreateDealRequest,
  ): Promise<Deal> {
    return this.deals.create(user, orgId, membership.role, body);
  }

  @Get(":dealId")
  @RequireCapability("deals.read.all")
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("dealId", dealIdPipe) dealId: string,
  ): Promise<Deal> {
    return this.deals.get(user, orgId, dealId);
  }

  @Patch(":dealId")
  @RequireCapability(WRITE)
  update(
    @CurrentUser() user: RequestUser,
    @CurrentMembership() membership: Membership,
    @Param("orgId") orgId: string,
    @Param("dealId", dealIdPipe) dealId: string,
    @Body(new ZodValidationPipe(updateDealRequestSchema)) body: UpdateDealRequest,
  ): Promise<Deal> {
    return this.deals.update(user, orgId, membership.role, dealId, body);
  }

  /**
   * The only way to change a deal's stage (D-052, D-057). The guard admits write-all and write-own
   * callers; the RPC then enforces ownership against the locked deal row.
   */
  @Post(":dealId/move")
  @HttpCode(HttpStatus.OK)
  @RequireCapability(WRITE)
  move(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("dealId", dealIdPipe) dealId: string,
    @Body(new ZodValidationPipe(moveDealRequestSchema)) body: MoveDealRequest,
    @Req() request: Request,
  ): Promise<Deal> {
    return this.deals.move(user, orgId, dealId, body, getRequestId(request));
  }

  @Post(":dealId/archive")
  @HttpCode(HttpStatus.OK)
  @RequireCapability(WRITE)
  archive(
    @CurrentUser() user: RequestUser,
    @CurrentMembership() membership: Membership,
    @Param("orgId") orgId: string,
    @Param("dealId", dealIdPipe) dealId: string,
    @Body(new ZodValidationPipe(archiveDealRequestSchema)) body: ArchiveDealRequest,
  ): Promise<Deal> {
    return this.deals.archive(user, orgId, membership.role, dealId, body);
  }

  @Post(":dealId/unarchive")
  @HttpCode(HttpStatus.OK)
  @RequireCapability(WRITE)
  unarchive(
    @CurrentUser() user: RequestUser,
    @CurrentMembership() membership: Membership,
    @Param("orgId") orgId: string,
    @Param("dealId", dealIdPipe) dealId: string,
    @Body(new ZodValidationPipe(archiveDealRequestSchema)) body: ArchiveDealRequest,
  ): Promise<Deal> {
    return this.deals.unarchive(user, orgId, membership.role, dealId, body);
  }
}
