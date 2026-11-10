import { compareMoney } from "@atlas/contracts";
import type { AutomationCondition } from "@atlas/contracts";

/** The facts a `deal.stage_changed` event (plus its deal row) provides to predicates. */
export interface AutomationFacts {
  /** The stage the deal moved to. Compared case-insensitively: uuid casing is not significant. */
  toStageId: string;
  /** The deal's value as a decimal string (never a JS number, D-053). */
  dealValue: string;
}

/**
 * Pure predicate evaluation (CRM-051): every condition must hold (AND). No I/O, no logging —
 * the caller loads the facts and reports the outcome, so this is trivially unit-testable.
 */
export function evaluateConditions(
  conditions: AutomationCondition[],
  facts: AutomationFacts,
): boolean {
  return conditions.every((condition) => evaluateCondition(condition, facts));
}

function evaluateCondition(condition: AutomationCondition, facts: AutomationFacts): boolean {
  if (condition.field === "stage") {
    return condition.value.toLowerCase() === facts.toStageId.toLowerCase();
  }
  const compared = compareMoney(facts.dealValue, condition.value);
  return condition.operator === "gt" ? compared > 0 : compared >= 0;
}
