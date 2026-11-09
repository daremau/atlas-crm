import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type {
  AutomationRule,
  AutomationRulePage,
  AutomationListQuery,
  CreateAutomationRuleRequest,
  UpdateAutomationRuleRequest,
} from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeCreatedAtIdCursor, encodeCreatedAtIdCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { AutomationsRepository } from "./automations.repository.js";
import type { AutomationWrite } from "./automations.repository.js";

function notFound(): DomainError {
  return new DomainError("NOT_FOUND", { detail: "Automation rule not found." });
}

/**
 * Automation rule application logic (CRM-049). Authorization is the guards' job
 * (`automations.manage`, OWNER/ADMIN); the service owns cursor rules, idempotent enable/disable and
 * structured logging. It never builds HTTP responses.
 */
@Injectable()
export class AutomationsService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly automations: AutomationsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(
    user: RequestUser,
    orgId: string,
    query: AutomationListQuery,
  ): Promise<AutomationRulePage> {
    const after = query.cursor === undefined ? undefined : decodeCreatedAtIdCursor(query.cursor);
    // One extra row tells us whether another page exists.
    const rows = await this.automations.list(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      after,
    );
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeCreatedAtIdCursor({ createdAt: last.createdAtRaw, id: last.rule.id })
        : null;
    this.logger.debug(
      {
        operation: "automations.list",
        organizationId: orgId,
        userId: user.id,
        count: pageRows.length,
      },
      "Automation rules listed",
    );
    return { items: pageRows.map((row) => row.rule), nextCursor };
  }

  async get(user: RequestUser, orgId: string, ruleId: string): Promise<AutomationRule> {
    const record = await this.automations.findById(this.supabase.forUser(user), orgId, ruleId);
    if (record === null) throw notFound();
    return record.rule;
  }

  async create(
    user: RequestUser,
    orgId: string,
    input: CreateAutomationRuleRequest,
  ): Promise<AutomationRule> {
    const record = await this.automations.create(this.supabase.forUser(user), orgId, input);
    this.logger.info(
      {
        operation: "automations.create",
        organizationId: orgId,
        userId: user.id,
        ruleId: record.rule.id,
      },
      "Automation rule created",
    );
    return record.rule;
  }

  async update(
    user: RequestUser,
    orgId: string,
    ruleId: string,
    input: UpdateAutomationRuleRequest,
  ): Promise<AutomationRule> {
    const values: AutomationWrite = {};
    if (input.name !== undefined) values.name = input.name;
    if (input.enabled !== undefined) values.enabled = input.enabled;
    if (input.conditions !== undefined) values.conditions = input.conditions;
    if (input.actions !== undefined) values.actions = input.actions;
    const record = await this.automations.update(
      this.supabase.forUser(user),
      orgId,
      ruleId,
      input.expectedVersion,
      values,
    );
    this.logger.info(
      {
        operation: "automations.update",
        organizationId: orgId,
        userId: user.id,
        ruleId,
        version: record.rule.version,
      },
      "Automation rule updated",
    );
    return record.rule;
  }

  /**
   * Enable/disable. Asking for the state the rule already has is an idempotent no-op (200, current
   * rule, no version bump) whatever `expectedVersion` says, matching archive elsewhere.
   */
  async setEnabled(
    user: RequestUser,
    orgId: string,
    ruleId: string,
    enabled: boolean,
    expectedVersion: number,
  ): Promise<AutomationRule> {
    const client = this.supabase.forUser(user);
    const current = await this.automations.findById(client, orgId, ruleId);
    if (current === null) throw notFound();
    if (current.rule.enabled === enabled) return current.rule;
    const record = await this.automations.update(client, orgId, ruleId, expectedVersion, {
      enabled,
    });
    this.logger.info(
      {
        operation: enabled ? "automations.enable" : "automations.disable",
        organizationId: orgId,
        userId: user.id,
        ruleId,
        version: record.rule.version,
      },
      enabled ? "Automation rule enabled" : "Automation rule disabled",
    );
    return record.rule;
  }

  async remove(user: RequestUser, orgId: string, ruleId: string): Promise<void> {
    const removed = await this.automations.remove(this.supabase.forUser(user), orgId, ruleId);
    if (!removed) throw notFound();
    this.logger.info(
      { operation: "automations.delete", organizationId: orgId, userId: user.id, ruleId },
      "Automation rule deleted",
    );
  }
}
