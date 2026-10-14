import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
} from "@nestjs/common";
import { z } from "zod";
import { pageQuerySchema, updateMemberRoleRequestSchema } from "@atlas/contracts";
import type { Member, Page, PageQuery, UpdateMemberRoleRequest } from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { MembersService } from "./members.service.js";

const userIdPipe = new ZodValidationPipe(z.uuid());

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`.
@Controller("organizations/:orgId/members")
@OrgScoped()
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @RequireCapability("members.read")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ): Promise<Page<Member>> {
    return this.members.list(user, orgId, query);
  }

  @Patch(":userId")
  @RequireCapability("members.manage")
  changeRole(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("userId", userIdPipe) userId: string,
    @Body(new ZodValidationPipe(updateMemberRoleRequestSchema)) body: UpdateMemberRoleRequest,
  ): Promise<Member> {
    return this.members.changeRole(user, orgId, userId, body.role);
  }

  @Delete(":userId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireCapability("members.manage")
  remove(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("userId", userIdPipe) userId: string,
  ): Promise<void> {
    return this.members.remove(user, orgId, userId);
  }
}
