import { Injectable } from "@nestjs/common";
import type { PostgrestError } from "@supabase/supabase-js";
import { PinoLogger } from "nestjs-pino";
import { automationRuleSchema } from "@atlas/contracts";
import type { AutomationRule, CreateAutomationRuleRequest } from "@atlas/contracts";
import type { Database, Json } from "@atlas/database-types";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { CreatedAtIdCursor } from "../common/pagination/cursor.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

type AutomationRow = Database["public"]["Tables"]["automation_rules"]["Row"];
type AutomationInsert = Database["public"]["Tables"]["automation_rules"]["Insert"];
type AutomationUpdate = Database["public"]["Tables"]["automation_rules"]["Update"];

/** A rule plus the database timestamp the keyset cursor needs. */
export interface AutomationRecord {
  rule: AutomationRule;
  createdAtRaw: string;
}

/** Fields a client may write, in database column names (undefined = leave unchanged). */
export interface AutomationWrite {
  name?: string;
  enabled?: boolean;
  conditions?: NonNullable<Json>;
  actions?: NonNullable<Json>;
}

function toIso(value: string): string {
  return new Date(value).toISOString();
}

function toRecord(row: AutomationRow): AutomationRecord {
  const parsed = automationRuleSchema.safeParse({
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    enabled: row.enabled,
    triggerType: row.trigger_type,
    conditions: row.conditions,
    actions: row.actions,
    createdBy: row.created_by,
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });
  if (!parsed.success) {
    // The CHECK constraint should make this impossible; surface it as a bug, never leak the row.
    throw new DomainError("INTERNAL_ERROR", {
      detail: "An automation rule had an unexpected shape.",
    });
  }
  return { rule: parsed.data, createdAtRaw: row.created_at };
}

/**
 * All Supabase access for automation rules, through the caller's user-scoped client. The RLS
 * policies already restrict every command to OWNER/ADMIN; each statement still filters on the
 * route's organization id explicitly (AGENTS.md section 9).
 */
@Injectable()
export class AutomationsRepository {
  constructor(private readonly logger: PinoLogger) {}

  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    after: CreatedAtIdCursor | undefined,
  ): Promise<AutomationRecord[]> {
    let select = client
      .from("automation_rules")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);
    if (after !== undefined) {
      select = select.or(
        `created_at.lt.${after.createdAt},and(created_at.eq.${after.createdAt},id.lt.${after.id})`,
      );
    }
    const { data, error } = await select;
    if (error) throw this.mapError(error, "automations.list");
    return data.map(toRecord);
  }

  async findById(
    client: UserSupabaseClient,
    orgId: string,
    ruleId: string,
  ): Promise<AutomationRecord | null> {
    const { data, error } = await client
      .from("automation_rules")
      .select("*")
      .eq("organization_id", orgId)
      .eq("id", ruleId)
      .maybeSingle();
    if (error) throw this.mapError(error, "automations.get");
    return data === null ? null : toRecord(data);
  }

  async create(
    client: UserSupabaseClient,
    orgId: string,
    input: CreateAutomationRuleRequest,
  ): Promise<AutomationRecord> {
    const insert: AutomationInsert = {
      // organization_id and created_by come from the route and auth.uid(), never the body.
      organization_id: orgId,
      name: input.name,
      enabled: input.enabled,
      trigger_type: input.triggerType,
      conditions: input.conditions,
      actions: input.actions,
    };
    const { data, error } = await client
      .from("automation_rules")
      .insert(insert)
      .select("*")
      .single();
    if (error) throw this.mapError(error, "automations.create");
    return toRecord(data);
  }

  /** Version-checked update (D-044); zero rows is 404 or 409, told apart by a re-select. */
  async update(
    client: UserSupabaseClient,
    orgId: string,
    ruleId: string,
    expectedVersion: number,
    values: AutomationWrite,
  ): Promise<AutomationRecord> {
    const patch: AutomationUpdate = { ...values };
    const { data, error } = await client
      .from("automation_rules")
      .update(patch)
      .eq("organization_id", orgId)
      .eq("id", ruleId)
      .eq("version", expectedVersion)
      .select("*");
    if (error) throw this.mapError(error, "automations.update");
    const row = data[0];
    if (row !== undefined) return toRecord(row);

    const current = await this.findById(client, orgId, ruleId);
    if (current === null) {
      throw new DomainError("NOT_FOUND", { detail: "Automation rule not found." });
    }
    throw new DomainError("VERSION_CONFLICT", {
      detail: `This rule is now at version ${String(current.rule.version)}.`,
    });
  }

  /** Hard delete: rules are configuration and executions cascade. `false` = not found. */
  async remove(client: UserSupabaseClient, orgId: string, ruleId: string): Promise<boolean> {
    const { data, error } = await client
      .from("automation_rules")
      .delete()
      .eq("organization_id", orgId)
      .eq("id", ruleId)
      .select("id");
    if (error) throw this.mapError(error, "automations.delete");
    return data.length > 0;
  }

  private mapError(error: PostgrestError, operation: string): DomainError {
    return mapPostgrestError(error, this.logger, operation);
  }
}
