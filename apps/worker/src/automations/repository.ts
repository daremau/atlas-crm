import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";
import type { Logger } from "@atlas/logger";
import {
  automationActionsSchema,
  automationConditionsSchema,
  automationTriggerTypeSchema,
} from "@atlas/contracts";
import type { AutomationAction, AutomationCondition } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import { dealValueToMoney } from "./money.js";

/** An enabled rule as the evaluator consumes it: parsed conditions and actions. */
export interface AutomationRuleRecord {
  id: string;
  organizationId: string;
  name: string;
  enabled: boolean;
  createdBy: string | null;
  conditions: AutomationCondition[];
  actions: AutomationAction[];
}

/**
 * Parses one `automation_rules` row (CRM-051). The payload contract lives in
 * `@atlas/contracts` and is mirrored by a CHECK in SQL (D-089), so an unparsable row means a
 * broken invariant, not bad input: callers fail the delivery loudly (`PermanentError`, naming
 * the rule) instead of silently skipping configuration the owner wrote.
 */
export function parseAutomationRuleRow(row: unknown): AutomationRuleRecord {
  const fail = (reason: string): PermanentError => {
    const id =
      typeof row === "object" && row !== null && typeof (row as { id?: unknown }).id === "string"
        ? (row as { id: string }).id
        : "unknown";
    return new PermanentError(`Automation rule ${id} failed contract validation: ${reason}`);
  };
  if (typeof row !== "object" || row === null) throw fail("not an object");
  const record = row as Record<string, unknown>;
  if (typeof record["id"] !== "string") throw fail("id is not a string");
  if (typeof record["organization_id"] !== "string") throw fail("organization_id is not a string");
  if (typeof record["name"] !== "string") throw fail("name is not a string");
  if (typeof record["enabled"] !== "boolean") throw fail("enabled is not a boolean");
  if (record["created_by"] !== null && typeof record["created_by"] !== "string") {
    throw fail("created_by is neither null nor a string");
  }
  const trigger = automationTriggerTypeSchema.safeParse(record["trigger_type"]);
  if (!trigger.success) throw fail("trigger_type is not supported");
  const conditions = automationConditionsSchema.safeParse(record["conditions"]);
  if (!conditions.success) throw fail("conditions are invalid");
  const actions = automationActionsSchema.safeParse(record["actions"]);
  if (!actions.success) throw fail("actions are invalid");
  return {
    id: record["id"],
    organizationId: record["organization_id"],
    name: record["name"],
    enabled: record["enabled"],
    createdBy: record["created_by"],
    conditions: conditions.data,
    actions: actions.data,
  };
}

/**
 * Automation reads and trigger writes through the worker's service-role client (D-009). Every
 * statement carries the explicit `organization_id` from the envelope, which the dispatcher
 * built from the system-written outbox row.
 */
export class AutomationRepository {
  constructor(
    private readonly client: SupabaseClient<Database>,
    private readonly logger: Logger,
  ) {}

  /** Enabled rules for the trigger, oldest first (deterministic evaluation order). */
  async listEnabledRules(organizationId: string): Promise<AutomationRuleRecord[]> {
    const { data, error } = await this.client
      .from("automation_rules")
      .select("id, organization_id, name, enabled, created_by, trigger_type, conditions, actions")
      .eq("organization_id", organizationId)
      .eq("enabled", true)
      .eq("trigger_type", "deal.stage_changed")
      .order("created_at", { ascending: true });
    if (error) {
      throw new Error(`Failed to load automation rules: ${error.message}`);
    }
    return data.map(parseAutomationRuleRow);
  }

  /**
   * The deal's value as a decimal string, or null when the deal is gone (deleted or moved
   * tenant mid-flight — the caller skips evaluation, CRM-035 precedent).
   */
  async getDealValue(organizationId: string, dealId: string): Promise<string | null> {
    const { data, error } = await this.client
      .from("deals")
      .select("value")
      .eq("organization_id", organizationId)
      .eq("id", dealId)
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to load deal value: ${error.message}`);
    }
    if (data === null) return null;
    return dealValueToMoney(data.value);
  }

  /**
   * Records one PENDING execution per matched rule (CRM-051). The unique `(rule_id, event_id)`
   * key with `ignoreDuplicates` makes this race-free: concurrent redeliveries agree on
   * exactly the created set, and a second delivery of the same event creates nothing.
   */
  async createPendingExecutions(
    organizationId: string,
    eventId: string,
    ruleIds: string[],
  ): Promise<{ created: number }> {
    if (ruleIds.length === 0) return { created: 0 };
    const { data, error } = await this.client
      .from("automation_executions")
      .upsert(
        ruleIds.map((ruleId) => ({
          organization_id: organizationId,
          rule_id: ruleId,
          event_id: eventId,
          status: "PENDING",
        })),
        { onConflict: "rule_id,event_id", ignoreDuplicates: true },
      )
      .select("id");
    if (error) {
      throw new Error(`Failed to record automation executions: ${error.message}`);
    }
    this.logger.debug(
      {
        operation: "worker.automation",
        organizationId,
        eventId,
        requested: ruleIds.length,
        created: data.length,
      },
      "Pending automation executions recorded",
    );
    return { created: data.length };
  }
}
