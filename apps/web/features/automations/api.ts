import "server-only";
import { automationRulePageSchema, automationRuleSchema } from "@atlas/contracts";
import type {
  AutomationRule,
  AutomationRulePage,
  CreateAutomationRuleRequest,
  UpdateAutomationRuleRequest,
} from "@atlas/contracts";
import { apiFetch, apiFetchNoContent } from "@/lib/api/server";

const automationsPath = (orgId: string) =>
  `/api/v1/organizations/${encodeURIComponent(orgId)}/automations`;

export async function listAutomations(
  orgId: string,
  query: { limit: number; cursor?: string },
): Promise<AutomationRulePage> {
  const params = new URLSearchParams({ limit: String(query.limit) });
  if (query.cursor !== undefined) params.set("cursor", query.cursor);
  return apiFetch(`${automationsPath(orgId)}?${params.toString()}`, {
    schema: automationRulePageSchema,
  });
}

export async function getAutomation(orgId: string, ruleId: string): Promise<AutomationRule> {
  return apiFetch(`${automationsPath(orgId)}/${encodeURIComponent(ruleId)}`, {
    schema: automationRuleSchema,
  });
}

export async function createAutomationRequest(
  orgId: string,
  body: CreateAutomationRuleRequest,
): Promise<AutomationRule> {
  return apiFetch(automationsPath(orgId), {
    method: "POST",
    body,
    schema: automationRuleSchema,
  });
}

export async function updateAutomationRequest(
  orgId: string,
  ruleId: string,
  body: UpdateAutomationRuleRequest,
): Promise<AutomationRule> {
  return apiFetch(`${automationsPath(orgId)}/${encodeURIComponent(ruleId)}`, {
    method: "PATCH",
    body,
    schema: automationRuleSchema,
  });
}

export async function setAutomationEnabledRequest(
  orgId: string,
  ruleId: string,
  enabled: boolean,
  expectedVersion: number,
): Promise<AutomationRule> {
  return apiFetch(
    `${automationsPath(orgId)}/${encodeURIComponent(ruleId)}/${enabled ? "enable" : "disable"}`,
    { method: "POST", body: { expectedVersion }, schema: automationRuleSchema },
  );
}

export async function deleteAutomationRequest(orgId: string, ruleId: string): Promise<void> {
  return apiFetchNoContent(`${automationsPath(orgId)}/${encodeURIComponent(ruleId)}`, {
    method: "DELETE",
  });
}
