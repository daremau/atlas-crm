"use server";

import { redirect } from "next/navigation";
import {
  createAutomationRuleRequestSchema,
  updateAutomationRuleRequestSchema,
} from "@atlas/contracts";
import { ApiError } from "@/lib/api/errors";
import {
  createAutomationRequest,
  deleteAutomationRequest,
  setAutomationEnabledRequest,
  updateAutomationRequest,
} from "./api";
import { buildConditions } from "./format";

export type AutomationField =
  "name" | "stageId" | "value" | "taskTitle" | "taskDescription" | "dueInDays";

export interface AutomationFormState {
  formError?: string;
  fieldErrors?: Partial<Record<AutomationField, string>>;
  requestId?: string;
  conflict?: boolean;
}

type Action = "create" | "update" | "toggle" | "delete";

function read(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function apiFailure(error: unknown, action: Action): AutomationFormState | never {
  if (!(error instanceof ApiError)) throw error;
  if (error.status === 401) redirect("/sign-in");
  if (error.status === 409) {
    return {
      conflict: true,
      formError: "This rule changed since you opened it. Reload the latest version and try again.",
    };
  }
  if (error.status === 403) {
    return { formError: "Your role cannot manage automations." };
  }
  return {
    formError:
      error.detail ?? `The rule could not be ${action === "create" ? "created" : "changed"}.`,
    ...(error.requestId === undefined ? {} : { requestId: error.requestId }),
  };
}

function fieldOf(path: readonly (string | number | symbol)[]): AutomationField | null {
  if (path[0] === "name") return "name";
  if (path[0] === "conditions") return null;
  if (path[0] === "actions") {
    const key = path[2];
    if (key === "title") return "taskTitle";
    if (key === "description") return "taskDescription";
    if (key === "dueInDays") return "dueInDays";
  }
  return null;
}

function buildBody(formData: FormData) {
  const conditions = buildConditions({
    stageId: read(formData, "stageId"),
    value: read(formData, "value"),
  });
  if (!conditions.ok) {
    return { ok: false as const, fieldErrors: { [conditions.field]: conditions.message } };
  }
  const description = read(formData, "taskDescription").trim();
  const dueInDays = Number(read(formData, "dueInDays") || "3");
  const parsed = createAutomationRuleRequestSchema.safeParse({
    name: read(formData, "name"),
    enabled: formData.get("enabled") === "on",
    conditions: conditions.conditions,
    actions: [
      {
        type: "create_task",
        title: read(formData, "taskTitle"),
        ...(description === "" ? {} : { description }),
        assignee: read(formData, "assignee") === "deal_owner" ? "deal_owner" : "rule_creator",
        priority: read(formData, "priority") || "MEDIUM",
        dueInDays: Number.isInteger(dueInDays) ? dueInDays : Number.NaN,
      },
    ],
  });
  if (!parsed.success) {
    const fieldErrors: Partial<Record<AutomationField, string>> = {};
    for (const issue of parsed.error.issues) {
      const field = fieldOf(issue.path);
      if (field !== null && fieldErrors[field] === undefined) fieldErrors[field] = issue.message;
    }
    if (Object.keys(fieldErrors).length > 0) return { ok: false as const, fieldErrors };
    return {
      ok: false as const,
      formError: parsed.error.issues[0]?.message ?? "Check the rule and try again.",
    };
  }
  return { ok: true as const, body: parsed.data };
}

export async function createAutomation(
  orgId: string,
  _previous: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const built = buildBody(formData);
  if (!built.ok) return built;
  try {
    await createAutomationRequest(orgId, built.body);
  } catch (error) {
    return apiFailure(error, "create");
  }
  redirect("/app/automations?notice=created");
}

export async function updateAutomation(
  orgId: string,
  ruleId: string,
  _previous: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const expectedVersion = Number(read(formData, "expectedVersion"));
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    return { formError: "Reload the rule and try again." };
  }
  const built = buildBody(formData);
  if (!built.ok) return built;
  const update = updateAutomationRuleRequestSchema.safeParse({
    expectedVersion,
    name: built.body.name,
    enabled: built.body.enabled,
    conditions: built.body.conditions,
    actions: built.body.actions,
  });
  if (!update.success) {
    return { formError: update.error.issues[0]?.message ?? "Check the rule and try again." };
  }
  try {
    await updateAutomationRequest(orgId, ruleId, update.data);
  } catch (error) {
    return apiFailure(error, "update");
  }
  redirect("/app/automations?notice=updated");
}

export interface AutomationActionResult {
  ok: boolean;
  formError?: string;
  conflict?: boolean;
}

function resultFailure(error: unknown, message: string): AutomationActionResult {
  if (!(error instanceof ApiError)) throw error;
  if (error.status === 401) redirect("/sign-in");
  if (error.status === 409) {
    return {
      ok: false,
      conflict: true,
      formError: "This rule changed since you opened it. Reload and try again.",
    };
  }
  return { ok: false, formError: error.detail ?? message };
}

export async function setAutomationEnabled(
  orgId: string,
  ruleId: string,
  enabled: boolean,
  expectedVersion: number,
): Promise<AutomationActionResult> {
  try {
    await setAutomationEnabledRequest(orgId, ruleId, enabled, expectedVersion);
    return { ok: true };
  } catch (error) {
    return resultFailure(error, "The rule could not be changed.");
  }
}

export async function deleteAutomation(
  orgId: string,
  ruleId: string,
): Promise<AutomationActionResult> {
  try {
    await deleteAutomationRequest(orgId, ruleId);
    return { ok: true };
  } catch (error) {
    return resultFailure(error, "The rule could not be deleted.");
  }
}
