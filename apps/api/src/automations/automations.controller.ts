import {
  Body,
  Controller,
  Delete,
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
  automationListQuerySchema,
  automationVersionRequestSchema,
  createAutomationRuleRequestSchema,
  updateAutomationRuleRequestSchema,
} from "@atlas/contracts";
import type {
  AutomationRule,
  AutomationRulePage,
  AutomationListQuery,
  AutomationVersionRequest,
  CreateAutomationRuleRequest,
  UpdateAutomationRuleRequest,
} from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { AutomationsService } from "./automations.service.js";

const ruleIdPipe = new ZodValidationPipe(z.uuid());

// Every route requires `automations.manage` (OWNER/ADMIN): SALES_REP and MANAGER get 403, outsiders
// 404 (D-089). The route audit and the endpoint x role matrix keep that honest.
@Controller("organizations/:orgId/automations")
@OrgScoped()
export class AutomationsController {
  constructor(private readonly automations: AutomationsService) {}

  @Get()
  @RequireCapability("automations.manage")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(automationListQuerySchema)) query: AutomationListQuery,
  ): Promise<AutomationRulePage> {
    return this.automations.list(user, orgId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireCapability("automations.manage")
  create(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Body(new ZodValidationPipe(createAutomationRuleRequestSchema))
    body: CreateAutomationRuleRequest,
  ): Promise<AutomationRule> {
    return this.automations.create(user, orgId, body);
  }

  @Get(":ruleId")
  @RequireCapability("automations.manage")
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("ruleId", ruleIdPipe) ruleId: string,
  ): Promise<AutomationRule> {
    return this.automations.get(user, orgId, ruleId);
  }

  @Patch(":ruleId")
  @RequireCapability("automations.manage")
  update(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("ruleId", ruleIdPipe) ruleId: string,
    @Body(new ZodValidationPipe(updateAutomationRuleRequestSchema))
    body: UpdateAutomationRuleRequest,
  ): Promise<AutomationRule> {
    return this.automations.update(user, orgId, ruleId, body);
  }

  @Post(":ruleId/enable")
  @HttpCode(HttpStatus.OK)
  @RequireCapability("automations.manage")
  enable(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("ruleId", ruleIdPipe) ruleId: string,
    @Body(new ZodValidationPipe(automationVersionRequestSchema)) body: AutomationVersionRequest,
  ): Promise<AutomationRule> {
    return this.automations.setEnabled(user, orgId, ruleId, true, body.expectedVersion);
  }

  @Post(":ruleId/disable")
  @HttpCode(HttpStatus.OK)
  @RequireCapability("automations.manage")
  disable(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("ruleId", ruleIdPipe) ruleId: string,
    @Body(new ZodValidationPipe(automationVersionRequestSchema)) body: AutomationVersionRequest,
  ): Promise<AutomationRule> {
    return this.automations.setEnabled(user, orgId, ruleId, false, body.expectedVersion);
  }

  @Delete(":ruleId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireCapability("automations.manage")
  remove(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("ruleId", ruleIdPipe) ruleId: string,
  ): Promise<void> {
    return this.automations.remove(user, orgId, ruleId);
  }
}
