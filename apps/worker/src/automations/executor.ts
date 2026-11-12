import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";
import type { Logger } from "@atlas/logger";
import type { AutomationAction } from "@atlas/contracts";
import { createMetrics, withSpan } from "@atlas/tracing";
import type { AtlasMetrics } from "@atlas/tracing";
import { parseAutomationRuleRow } from "./repository.js";

/** One PENDING execution with the rule payload needed to perform it. */
export interface DueExecution {
  executionId: string;
  ruleId: string;
  ruleName: string;
  ruleEnabled: boolean;
  ruleCreatedBy: string | null;
  actions: AutomationAction[];
  /** Set when the rule row no longer parses: the execution fails without performing. */
  invalid: string | null;
}

export interface ExecutionOutcome {
  executed: number;
  skipped: number;
  failed: number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Idempotent execution of triggered automations (CRM-052, D-093). The evaluator (CRM-051)
 * records PENDING rows first; this claims each row exactly once by performing all of the
 * rule's actions and marking COMPLETED inside one RPC transaction. A redelivery (or a
 * concurrent sweep) finds non-PENDING rows and performs nothing, so no duplicate tasks can
 * appear. One execution's failure never blocks the rest; only codeless errors (the database
 * itself unreachable) propagate for BullMQ retry, leaving rows PENDING.
 */
export class AutomationExecutor {
  constructor(
    private readonly client: SupabaseClient<Database>,
    private readonly logger: Logger,
    private readonly execMetrics: AtlasMetrics = createMetrics(),
  ) {}

  async executeDue(
    organizationId: string,
    eventId: string,
    dealId: string,
    requestId: string,
  ): Promise<ExecutionOutcome> {
    // Runs inside the dispatch span when reached through a delivery (CRM-063): same trace,
    // one more span for the automation sweep itself.
    return withSpan(
      "automations.execute",
      { operation: "worker.automation.execute", organizationId, eventId, requestId },
      () => this.sweep(organizationId, eventId, dealId, requestId),
    );
  }

  private async sweep(
    organizationId: string,
    eventId: string,
    dealId: string,
    requestId: string,
  ): Promise<ExecutionOutcome> {
    const base = { operation: "worker.automation.execute", organizationId, eventId, requestId };
    const due = await this.listPendingExecutions(organizationId, eventId);
    if (due.length === 0) return { executed: 0, skipped: 0, failed: 0 };

    const outcome: ExecutionOutcome = { executed: 0, skipped: 0, failed: 0 };
    for (const execution of due) {
      try {
        if (execution.invalid !== null) {
          await this.markFailed(organizationId, execution.executionId, execution.invalid);
          this.logger.warn(
            { ...base, ruleId: execution.ruleId },
            "Rule configuration invalid; execution failed without performing",
          );
          outcome.failed += 1;
          continue;
        }
        if (!execution.ruleEnabled) {
          // The owner disabled the rule after it triggered: respect the latest intent and
          // leave the row PENDING rather than executing against it.
          this.logger.warn({ ...base, ruleId: execution.ruleId }, "Rule disabled; not executing");
          outcome.skipped += 1;
          continue;
        }
        const completed = await this.executeOne(organizationId, eventId, dealId, execution);
        if (completed) {
          outcome.executed += 1;
        } else {
          outcome.skipped += 1;
        }
      } catch (error) {
        // Coded failures (domain codes, constraint violations) are terminal for this
        // execution: record FAILED so the row never blocks a sweep again. A codeless error
        // means the database call itself never completed — rethrow for BullMQ retry.
        if (isCodedError(error)) {
          await this.markFailed(organizationId, execution.executionId, messageOf(error));
          this.logger.warn(
            { ...base, ruleId: execution.ruleId, err: error },
            "Automation execution failed permanently",
          );
          outcome.failed += 1;
        } else {
          throw error;
        }
      }
    }
    this.logger.info({ ...base, ...outcome }, "Automation executions swept");
    // Outcome totals mirror the per-execution increments above (CRM-064): one series with an
    // `outcome` label keeps dashboards simple and cardinality bounded (no rule ids).
    this.execMetrics.automationExecutions.add(outcome.executed, { outcome: "executed" });
    this.execMetrics.automationExecutions.add(outcome.skipped, { outcome: "skipped" });
    this.execMetrics.automationExecutions.add(outcome.failed, { outcome: "failed" });
    return outcome;
  }

  /** True when the execution completed here; false when another claimer won or it vanished. */
  private async executeOne(
    organizationId: string,
    eventId: string,
    dealId: string,
    execution: DueExecution,
  ): Promise<boolean> {
    // All actions were strictly validated when the rule row was parsed; the payload maps them
    // one-to-one onto task columns.
    const dealOwner = await this.getDealOwner(organizationId, dealId);
    if (dealOwner === undefined) {
      throw coded("Deal no longer exists");
    }
    const payload = execution.actions.map((action) => ({
      title: action.title,
      description: action.description ?? null,
      assigned_to: action.assignee === "deal_owner" ? dealOwner : execution.ruleCreatedBy,
      created_by: execution.ruleCreatedBy,
      priority: action.priority,
      due_in_days: action.dueInDays,
    }));
    const args = {
      p_org_id: organizationId,
      p_execution_id: execution.executionId,
      p_rule_id: execution.ruleId,
      p_event_id: eventId,
      p_actions: payload,
      p_deal_id: dealId,
    };
    const { data, error } = await this.client.rpc("execute_automation_actions", args);
    if (error) throw coded(`${error.code}: ${error.message}`);
    const row = data[0];
    if (row?.out_completed !== true) return false;
    this.logger.info(
      {
        operation: "worker.automation.execute",
        organizationId,
        eventId,
        ruleId: execution.ruleId,
        tasks: row.out_task_ids.length,
      },
      "Automation execution completed",
    );
    return true;
  }

  private async listPendingExecutions(
    organizationId: string,
    eventId: string,
  ): Promise<DueExecution[]> {
    const { data, error } = await this.client
      .from("automation_executions")
      .select(
        "id, rule_id, automation_rules!inner(id, organization_id, name, enabled, created_by, trigger_type, conditions, actions)",
      )
      .eq("organization_id", organizationId)
      .eq("event_id", eventId)
      .eq("status", "PENDING");
    if (error) {
      throw new Error(`Failed to list pending automation executions: ${error.message}`);
    }
    return data.map((row) => {
      const rules = Array.isArray(row.automation_rules)
        ? row.automation_rules
        : [row.automation_rules];
      const raw: unknown = rules[0];
      // A rule deleted between trigger and sweep must fail just this execution (D-093:
      // coded failures are terminal for the execution, never sweep poison), like an
      // unparsable payload below.
      if (raw === undefined || raw === null) {
        return {
          executionId: row.id,
          ruleId: row.rule_id,
          ruleName: "unknown",
          ruleEnabled: false,
          ruleCreatedBy: null,
          actions: [],
          invalid: `Execution ${row.id} references a missing rule`,
        };
      }
      // Strict again: the rule payload is re-validated at execution time, so configuration
      // drift can never produce a half-formed task. An invalid row fails just its own
      // execution below instead of blocking the sweep.
      try {
        const rule = parseAutomationRuleRow(raw);
        return {
          executionId: row.id,
          ruleId: row.rule_id,
          ruleName: rule.name,
          ruleEnabled: rule.enabled,
          ruleCreatedBy: rule.createdBy,
          actions: rule.actions,
          invalid: null,
        };
      } catch (error) {
        return {
          executionId: row.id,
          ruleId: row.rule_id,
          ruleName: "unknown",
          ruleEnabled: false,
          ruleCreatedBy: null,
          actions: [],
          invalid: messageOf(error),
        };
      }
    });
  }

  /** The deal's owner, or null when unowned; undefined when the deal is gone. */
  private async getDealOwner(
    organizationId: string,
    dealId: string,
  ): Promise<string | null | undefined> {
    const { data, error } = await this.client
      .from("deals")
      .select("owner_id")
      .eq("organization_id", organizationId)
      .eq("id", dealId)
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to load deal owner: ${error.message}`);
    }
    if (data === null) return undefined;
    return data.owner_id;
  }

  private async markFailed(
    organizationId: string,
    executionId: string,
    message: string,
  ): Promise<void> {
    const { error } = await this.client
      .from("automation_executions")
      .update({
        status: "FAILED",
        error: message.slice(0, 500),
        completed_at: new Date().toISOString(),
      })
      .eq("organization_id", organizationId)
      .eq("id", executionId);
    if (error) {
      throw new Error(`Failed to mark automation execution failed: ${error.message}`);
    }
  }
}

/** A failure with a stable code: terminal for the execution, safe to record as FAILED. */
export function coded(message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code: "AUTOMATION_ACTION_FAILED" });
}

export function isCodedError(error: unknown): error is Error & { code: string } {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code: unknown = error.code;
  return typeof code === "string";
}
