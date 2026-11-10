import type { Logger } from "@atlas/logger";
import type { DealStageChangedEvent, JobEnvelope } from "@atlas/contracts";
import { evaluateConditions } from "./evaluate.js";
import type { AutomationRepository } from "./repository.js";

export interface AutomationEvaluation {
  evaluated: number;
  matched: number;
  triggered: number;
}

/**
 * Evaluates the event's enabled rules and records the trigger (CRM-051): one PENDING
 * `automation_executions` row per matched rule. Performing the action is CRM-053 and
 * idempotent claiming is CRM-052 — this stops at the recorded trigger, which is the
 * integration-observable outcome of this issue.
 */
export async function evaluateDealStageChanged(
  envelope: JobEnvelope,
  event: DealStageChangedEvent,
  repository: AutomationRepository,
  logger: Logger,
): Promise<AutomationEvaluation> {
  const base = {
    operation: "worker.automation",
    jobId: envelope.jobId,
    requestId: envelope.requestId,
    organizationId: envelope.organizationId,
    dealId: event.dealId,
  };

  const rules = await repository.listEnabledRules(envelope.organizationId);
  if (rules.length === 0) {
    logger.debug(base, "No enabled automation rules for the event");
    return { evaluated: 0, matched: 0, triggered: 0 };
  }

  const dealValue = await repository.getDealValue(envelope.organizationId, event.dealId);
  if (dealValue === null) {
    // The deal vanished between the move and the consumption: there is nothing sensible to
    // trigger on. Warn and acknowledge, like a vanished organization in CRM-035.
    logger.warn(base, "Deal gone; skipping automation evaluation");
    return { evaluated: rules.length, matched: 0, triggered: 0 };
  }

  const matched = rules.filter((rule) => {
    const holds = evaluateConditions(rule.conditions, {
      toStageId: event.toStageId,
      dealValue,
    });
    logger.debug({ ...base, ruleId: rule.id, holds }, "Automation rule evaluated");
    return holds;
  });

  const { created } =
    matched.length === 0
      ? { created: 0 }
      : await repository.createPendingExecutions(
          envelope.organizationId,
          envelope.jobId,
          matched.map((rule) => rule.id),
        );
  logger.info(
    { ...base, evaluated: rules.length, matched: matched.length, triggered: created },
    "Automation evaluation completed",
  );
  return { evaluated: rules.length, matched: matched.length, triggered: created };
}
