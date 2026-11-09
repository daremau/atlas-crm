import { describe, expect, it } from "vitest";
import type { AutomationRule } from "@atlas/contracts";
import { automationStatusLabel, buildConditions, describeAutomation } from "./format";

const STAGE = "11111111-1111-4111-8111-111111111111";

function rule(overrides: Partial<AutomationRule> = {}): AutomationRule {
  return {
    id: STAGE,
    organizationId: STAGE,
    name: "Manager review",
    enabled: true,
    triggerType: "deal.stage_changed",
    conditions: [
      { field: "stage", operator: "equals", value: STAGE },
      { field: "value", operator: "gt", value: "20000.00" },
    ],
    actions: [
      {
        type: "create_task",
        title: "Review the deal",
        assignee: "rule_creator",
        priority: "MEDIUM",
        dueInDays: 3,
      },
    ],
    createdBy: STAGE,
    version: 1,
    createdAt: "2026-11-09T10:00:00.000Z",
    updatedAt: "2026-11-09T10:00:00.000Z",
    ...overrides,
  };
}

describe("describeAutomation", () => {
  const stages = new Map([[STAGE, "Proposal (Sales pipeline)"]]);

  it("describes stage and value conditions and the task action", () => {
    expect(describeAutomation(rule(), stages)).toBe(
      "When the deal moves to Proposal (Sales pipeline) and the value is greater than 20,000.00 → create task “Review the deal”.",
    );
  });

  it("handles value-only and stage-only rules, and a removed stage", () => {
    expect(
      describeAutomation(
        rule({ conditions: [{ field: "value", operator: "gte", value: "0.50" }] }),
        stages,
      ),
    ).toContain("the value is at least 0.50");
    expect(
      describeAutomation(
        rule({ conditions: [{ field: "stage", operator: "equals", value: STAGE }] }),
        stages,
      ),
    ).toBe("When the deal moves to Proposal (Sales pipeline) → create task “Review the deal”.");
    expect(
      describeAutomation(
        rule({ conditions: [{ field: "stage", operator: "equals", value: STAGE }] }),
        new Map(),
      ),
    ).toContain("a removed stage");
  });

  it("lists multiple actions", () => {
    const text = describeAutomation(
      rule({
        actions: [
          {
            type: "create_task",
            title: "One",
            assignee: "rule_creator",
            priority: "LOW",
            dueInDays: 1,
          },
          {
            type: "create_task",
            title: "Two",
            assignee: "deal_owner",
            priority: "HIGH",
            dueInDays: 2,
          },
        ],
      }),
      stages,
    );
    expect(text).toContain("create task “One” and create task “Two”");
  });
});

describe("buildConditions", () => {
  it("builds stage-only, value-only and both", () => {
    expect(buildConditions({ stageId: STAGE, value: "" })).toEqual({
      ok: true,
      conditions: [{ field: "stage", operator: "equals", value: STAGE }],
    });
    expect(buildConditions({ stageId: "", value: "20000" })).toEqual({
      ok: true,
      conditions: [{ field: "value", operator: "gt", value: "20000.00" }],
    });
    expect(buildConditions({ stageId: STAGE, value: " 3500.5 " })).toEqual({
      ok: true,
      conditions: [
        { field: "stage", operator: "equals", value: STAGE },
        { field: "value", operator: "gt", value: "3500.50" },
      ],
    });
  });

  it("requires at least one condition", () => {
    expect(buildConditions({ stageId: " ", value: "" })).toEqual({
      ok: false,
      field: "stageId",
      message: "Choose a stage, an amount, or both.",
    });
  });

  it("rejects a malformed amount before the API is called", () => {
    const result = buildConditions({ stageId: "", value: "1.234" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("value");
  });
});

describe("automationStatusLabel", () => {
  it("labels enabled and disabled rules", () => {
    expect(automationStatusLabel(true)).toBe("Enabled");
    expect(automationStatusLabel(false)).toBe("Disabled");
  });
});
