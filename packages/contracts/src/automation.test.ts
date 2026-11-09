import { describe, expect, it } from "vitest";
import {
  automationActionsSchema,
  automationConditionsSchema,
  automationRuleSchema,
  createAutomationRuleRequestSchema,
  updateAutomationRuleRequestSchema,
} from "./automation.js";

const STAGE = "11111111-1111-4111-8111-111111111111";

const stageCondition = { field: "stage", operator: "equals", value: STAGE } as const;
const valueCondition = { field: "value", operator: "gt", value: "20000" } as const;
const action = { type: "create_task", title: "Review the deal" } as const;

describe("automation conditions", () => {
  it("accepts the documented stage and value conditions", () => {
    expect(automationConditionsSchema.parse([stageCondition, valueCondition])).toEqual([
      stageCondition,
      { ...valueCondition, value: "20000.00" },
    ]);
    expect(
      automationConditionsSchema.parse([{ field: "value", operator: "gte", value: "0.50" }]),
    ).toEqual([{ field: "value", operator: "gte", value: "0.50" }]);
  });

  it("rejects an empty list, unknown fields and wrong operators", () => {
    expect(automationConditionsSchema.safeParse([]).success).toBe(false);
    expect(
      automationConditionsSchema.safeParse([{ field: "name", operator: "equals", value: "x" }])
        .success,
    ).toBe(false);
    expect(
      automationConditionsSchema.safeParse([{ field: "stage", operator: "gt", value: STAGE }])
        .success,
    ).toBe(false);
    expect(
      automationConditionsSchema.safeParse([{ field: "value", operator: "equals", value: "10" }])
        .success,
    ).toBe(false);
  });

  it("rejects a non-uuid stage and malformed money (numbers or >2 decimals)", () => {
    expect(
      automationConditionsSchema.safeParse([{ field: "stage", operator: "equals", value: "lead" }])
        .success,
    ).toBe(false);
    for (const value of [20000, "020000", "1.234", "-5", "1e3"]) {
      expect(
        automationConditionsSchema.safeParse([{ field: "value", operator: "gt", value }]).success,
        String(value),
      ).toBe(false);
    }
  });

  it("caps the list at five", () => {
    expect(automationConditionsSchema.safeParse(Array(5).fill(stageCondition)).success).toBe(true);
    expect(automationConditionsSchema.safeParse(Array(6).fill(stageCondition)).success).toBe(false);
  });
});

describe("automation actions", () => {
  it("applies the documented defaults", () => {
    expect(automationActionsSchema.parse([action])).toEqual([
      {
        type: "create_task",
        title: "Review the deal",
        assignee: "rule_creator",
        priority: "MEDIUM",
        dueInDays: 3,
      },
    ]);
  });

  it("accepts a fully specified action", () => {
    expect(
      automationActionsSchema.parse([
        {
          type: "create_task",
          title: "Call the owner",
          description: "The deal is large",
          assignee: "deal_owner",
          priority: "HIGH",
          dueInDays: 1,
        },
      ]),
    ).toHaveLength(1);
  });

  it("rejects unknown action types, keys and out-of-range fields", () => {
    const base = { type: "create_task", title: "Task" };
    expect(automationActionsSchema.safeParse([]).success).toBe(false);
    expect(automationActionsSchema.safeParse([{ ...base, type: "send_email" }]).success).toBe(
      false,
    );
    expect(automationActionsSchema.safeParse([{ ...base, extra: true }]).success).toBe(false);
    expect(automationActionsSchema.safeParse([{ ...base, title: "   " }]).success).toBe(false);
    expect(automationActionsSchema.safeParse([{ ...base, title: "a".repeat(201) }]).success).toBe(
      false,
    );
    expect(
      automationActionsSchema.safeParse([{ ...base, description: "a".repeat(2001) }]).success,
    ).toBe(false);
    expect(automationActionsSchema.safeParse([{ ...base, assignee: "owner" }]).success).toBe(false);
    expect(automationActionsSchema.safeParse([{ ...base, priority: "URGENT" }]).success).toBe(
      false,
    );
    for (const dueInDays of [-1, 366, 1.5]) {
      expect(automationActionsSchema.safeParse([{ ...base, dueInDays }]).success).toBe(false);
    }
  });

  it("caps the list at five", () => {
    expect(automationActionsSchema.safeParse(Array(6).fill(action)).success).toBe(false);
  });
});

describe("automation rule requests", () => {
  it("defaults enabled and the trigger", () => {
    const parsed = createAutomationRuleRequestSchema.parse({
      name: "  Manager review  ",
      conditions: [valueCondition],
      actions: [action],
    });
    expect(parsed).toMatchObject({
      name: "Manager review",
      enabled: true,
      triggerType: "deal.stage_changed",
    });
  });

  it("rejects unknown fields on create", () => {
    expect(
      createAutomationRuleRequestSchema.safeParse({
        name: "x",
        conditions: [valueCondition],
        actions: [action],
        organizationId: STAGE,
      }).success,
    ).toBe(false);
  });

  it("requires expectedVersion and at least one change on update", () => {
    expect(updateAutomationRuleRequestSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(
      updateAutomationRuleRequestSchema.safeParse({ expectedVersion: 1, enabled: false }).success,
    ).toBe(true);
    expect(
      updateAutomationRuleRequestSchema.safeParse({ expectedVersion: 1, organizationId: STAGE })
        .success,
    ).toBe(false);
  });

  it("parses a full rule response", () => {
    expect(
      automationRuleSchema.parse({
        id: STAGE,
        organizationId: STAGE,
        name: "Manager review",
        enabled: true,
        triggerType: "deal.stage_changed",
        conditions: [valueCondition],
        actions: [{ ...action, assignee: "rule_creator", priority: "MEDIUM", dueInDays: 3 }],
        createdBy: STAGE,
        version: 1,
        createdAt: "2026-11-09T10:00:00.000Z",
        updatedAt: "2026-11-09T10:00:00.000Z",
      }),
    ).toMatchObject({ name: "Manager review", version: 1 });
  });
});
