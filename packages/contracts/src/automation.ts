import { z } from "zod";
import { moneyAmountSchema } from "./money.js";
import { pageQuerySchema, pageSchema } from "./pagination.js";
import { TASK_PRIORITIES } from "./task.js";

/**
 * Automations (CRM-048, plan sections 36/37). A rule is a trigger (`deal.stage_changed`), an AND
 * list of conditions on the moved deal, and a list of actions. The database mirrors this model
 * with a check (`private.automation_rule_payloads_valid`), so invalid JSON cannot be stored even
 * through a direct SQL write; the Zod schemas are the contract used by the API and the worker.
 */

export const AUTOMATION_TRIGGER_TYPES = ["deal.stage_changed"] as const;
export const AUTOMATION_CONDITION_FIELDS = ["stage", "value"] as const;
export const AUTOMATION_VALUE_OPERATORS = ["gt", "gte"] as const;
export const AUTOMATION_ACTION_TYPES = ["create_task"] as const;
export const AUTOMATION_ASSIGNEES = ["deal_owner", "rule_creator"] as const;
export const AUTOMATION_EXECUTION_STATUSES = ["PENDING", "COMPLETED", "FAILED"] as const;

export const automationTriggerTypeSchema = z.enum(AUTOMATION_TRIGGER_TYPES, {
  error: "Only the deal.stage_changed trigger is supported",
});

/** "The deal moved to this stage." `value` is the stage id. */
export const automationStageConditionSchema = z.strictObject({
  field: z.literal("stage"),
  operator: z.literal("equals"),
  value: z.uuid({ error: "Choose a stage" }),
});

/** "The deal's value is greater than (or at least) this amount." Money stays a decimal string. */
export const automationValueConditionSchema = z.strictObject({
  field: z.literal("value"),
  operator: z.enum(AUTOMATION_VALUE_OPERATORS),
  value: moneyAmountSchema,
});

export const automationConditionSchema = z.discriminatedUnion("field", [
  automationStageConditionSchema,
  automationValueConditionSchema,
]);

export type AutomationCondition = z.infer<typeof automationConditionSchema>;
export type AutomationAction = z.infer<typeof automationActionSchema>;

export const automationConditionsSchema = z
  .array(automationConditionSchema, { error: "Add at least one condition" })
  .min(1, "Add at least one condition")
  .max(5, "At most five conditions");

export const automationActionSchema = z.strictObject(
  {
    type: z.literal("create_task"),
    title: z
      .string({ error: "Enter a task title" })
      .trim()
      .min(1, "Enter a task title")
      .max(200, "Title must be 200 characters or fewer"),
    description: z
      .string()
      .trim()
      .max(2000, "Description must be 2000 characters or fewer")
      .optional(),
    assignee: z.enum(AUTOMATION_ASSIGNEES).default("rule_creator"),
    priority: z.enum(TASK_PRIORITIES).default("MEDIUM"),
    dueInDays: z.number().int().min(0).max(365).default(3),
  },
  { error: "Invalid task action" },
);

export const automationActionsSchema = z
  .array(automationActionSchema, { error: "Add at least one action" })
  .min(1, "Add at least one action")
  .max(5, "At most five actions");

const nameField = z
  .string({ error: "Enter a rule name" })
  .trim()
  .min(1, "Enter a rule name")
  .max(100, "Name must be 100 characters or fewer");

export const automationRuleSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string(),
  enabled: z.boolean(),
  triggerType: automationTriggerTypeSchema,
  conditions: automationConditionsSchema,
  actions: automationActionsSchema,
  createdBy: z.uuid().nullable(),
  version: z.number().int(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type AutomationRule = z.infer<typeof automationRuleSchema>;

export const automationRulePageSchema = pageSchema(automationRuleSchema);

export type AutomationRulePage = z.infer<typeof automationRulePageSchema>;

export const automationListQuerySchema = pageQuerySchema;

export type AutomationListQuery = z.infer<typeof automationListQuerySchema>;

export const createAutomationRuleRequestSchema = z.strictObject(
  {
    name: nameField,
    enabled: z.boolean().default(true),
    triggerType: automationTriggerTypeSchema.default("deal.stage_changed"),
    conditions: automationConditionsSchema,
    actions: automationActionsSchema,
  },
  { error: "Check the rule" },
);

export type CreateAutomationRuleRequest = z.infer<typeof createAutomationRuleRequestSchema>;

export const updateAutomationRuleRequestSchema = z
  .strictObject(
    {
      expectedVersion: z.number().int().min(1),
      name: nameField.optional(),
      enabled: z.boolean().optional(),
      conditions: automationConditionsSchema.optional(),
      actions: automationActionsSchema.optional(),
    },
    { error: "Check the rule" },
  )
  .refine(
    (body) => Object.keys(body).some((key) => key !== "expectedVersion"),
    "Change at least one field",
  );

export type UpdateAutomationRuleRequest = z.infer<typeof updateAutomationRuleRequestSchema>;

/** Body of `POST .../automations/:ruleId/enable` and `/disable` (D-044). */
export const automationVersionRequestSchema = z.strictObject(
  { expectedVersion: z.number().int().min(1) },
  { error: "Check the rule version" },
);

export type AutomationVersionRequest = z.infer<typeof automationVersionRequestSchema>;

export const automationExecutionStatusSchema = z.enum(AUTOMATION_EXECUTION_STATUSES);

export const automationExecutionSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  ruleId: z.uuid(),
  eventId: z.uuid(),
  status: automationExecutionStatusSchema,
  error: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  completedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type AutomationExecution = z.infer<typeof automationExecutionSchema>;
