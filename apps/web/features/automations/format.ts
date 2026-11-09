import { moneyAmountSchema } from "@atlas/contracts";
import type { AutomationCondition, AutomationRule, Pipeline } from "@atlas/contracts";

export interface StageOption {
  id: string;
  name: string;
}

/** Flatten every pipeline's stages into the form's stage options (named with their pipeline). */
export function stageOptions(pipelines: readonly Pipeline[]): StageOption[] {
  const options: StageOption[] = [];
  const seen = new Set<string>();
  for (const pipeline of pipelines) {
    for (const stage of pipeline.stages) {
      if (seen.has(stage.id)) continue;
      seen.add(stage.id);
      options.push({ id: stage.id, name: `${stage.name} (${pipeline.name})` });
    }
  }
  return options;
}

/** "When the deal moves to Proposal and the value is greater than 20,000.00 → create task “Review”." */
export function describeAutomation(
  rule: AutomationRule,
  stageNames: ReadonlyMap<string, string>,
): string {
  const conditions = rule.conditions.map((condition) => {
    if (condition.field === "stage") {
      return `the deal moves to ${stageNames.get(condition.value) ?? "a removed stage"}`;
    }
    const amount = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(condition.value as `${number}`);
    return `the value is ${condition.operator === "gt" ? "greater than" : "at least"} ${amount}`;
  });
  const actions = rule.actions.map((action) => `create task “${action.title}”`).join(" and ");
  return `When ${conditions.join(" and ")} → ${actions}.`;
}

/** Status label for the list badge. */
export function automationStatusLabel(enabled: boolean): string {
  return enabled ? "Enabled" : "Disabled";
}

export interface ConditionInput {
  stageId: string;
  value: string;
}

export type ConditionsResult =
  | { ok: true; conditions: AutomationCondition[] }
  | { ok: false; message: string; field: "stageId" | "value" };

/** Turns the two optional form fields into the AND condition list; at least one is required. */
export function buildConditions(input: ConditionInput): ConditionsResult {
  const conditions: AutomationCondition[] = [];
  const stageId = input.stageId.trim();
  const value = input.value.trim();
  if (stageId !== "") {
    conditions.push({ field: "stage", operator: "equals", value: stageId });
  }
  if (value !== "") {
    const parsed = moneyAmountSchema.safeParse(value);
    if (!parsed.success) {
      return {
        ok: false,
        field: "value",
        message: "Enter an amount like 20000 or 20000.50.",
      };
    }
    conditions.push({
      field: "value",
      operator: "gt",
      value: parsed.data,
    });
  }
  if (conditions.length === 0) {
    return {
      ok: false,
      field: "stageId",
      message: "Choose a stage, an amount, or both.",
    };
  }
  return { ok: true, conditions };
}
