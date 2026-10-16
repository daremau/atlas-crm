import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { z } from "zod";
import {
  createInvitationRequestSchema,
  invitationTokenRequestSchema,
  pageQuerySchema,
} from "@atlas/contracts";
import type {
  AcceptInvitationResponse,
  CreateInvitationRequest,
  CreateInvitationResponse,
  Invitation,
  InvitationPreview,
  InvitationTokenRequest,
  Page,
  PageQuery,
} from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { InvitationsService } from "./invitations.service.js";

const invitationIdPipe = new ZodValidationPipe(z.uuid());

/** Organization-scoped management routes (members.manage). `orgId` is checked by the guards. */
@Controller("organizations/:orgId/invitations")
@OrgScoped()
export class OrgInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireCapability("members.manage")
  create(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Body(new ZodValidationPipe(createInvitationRequestSchema)) body: CreateInvitationRequest,
  ): Promise<CreateInvitationResponse> {
    return this.invitations.create(user, orgId, body);
  }

  @Get()
  @RequireCapability("members.manage")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ): Promise<Page<Invitation>> {
    return this.invitations.list(user, orgId, query);
  }

  @Delete(":invitationId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireCapability("members.manage")
  revoke(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("invitationId", invitationIdPipe) invitationId: string,
  ): Promise<void> {
    return this.invitations.revoke(user, orgId, invitationId);
  }
}

/**
 * Invitee routes: any authenticated user holding a token. The token travels only in the JSON body
 * (never the URL, which pino-http logs) and the invited email is matched in the database against
 * the caller's own confirmed address (D-037).
 */
@Controller("invitations")
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post("preview")
  @HttpCode(HttpStatus.OK)
  preview(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(invitationTokenRequestSchema)) body: InvitationTokenRequest,
  ): Promise<InvitationPreview> {
    return this.invitations.preview(user, body.token);
  }

  @Post("accept")
  @HttpCode(HttpStatus.OK)
  accept(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(invitationTokenRequestSchema)) body: InvitationTokenRequest,
  ): Promise<AcceptInvitationResponse> {
    return this.invitations.accept(user, body.token);
  }
}
