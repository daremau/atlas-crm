import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { AutomationCondition } from "@atlas/contracts";
import { evaluateConditions } from "./evaluate.js";

const STAGE = randomUUID();

function stage(value: string = STAGE): AutomationCondition {
  return { field: "stage", operator: "equals", value };
}

function value(operator: "gt" | "gte", amount: string): AutomationCondition {
  return { field: "value", operator, value: amount };
}

describe("evaluateConditions", () => {
  it("matches the stage the deal moved to", () => {
    expect(evaluateConditions([stage()], { toStageId: STAGE, dealValue: "10.00" })).toBe(true);
    expect(evaluateConditions([stage()], { toStageId: randomUUID(), dealValue: "10.00" })).toBe(
      false,
    );
  });

  it("compares stage ids case-insensitively", () => {
    expect(
      evaluateConditions([stage(STAGE.toUpperCase())], {
        toStageId: STAGE.toLowerCase(),
        dealValue: "10.00",
      }),
    ).toBe(true);
  });

  it("applies gt and gte with an equality boundary", () => {
    expect(
      evaluateConditions([value("gt", "20000.00")], { toStageId: STAGE, dealValue: "20000.01" }),
    ).toBe(true);
    expect(
      evaluateConditions([value("gt", "20000.00")], { toStageId: STAGE, dealValue: "20000.00" }),
    ).toBe(false);
    expect(
      evaluateConditions([value("gte", "20000.00")], { toStageId: STAGE, dealValue: "20000.00" }),
    ).toBe(true);
    expect(
      evaluateConditions([value("gte", "20000.00")], { toStageId: STAGE, dealValue: "19999.99" }),
    ).toBe(false);
  });

  it("compares across magnitudes without floats", () => {
    expect(
      evaluateConditions([value("gt", "999999999999.99")], {
        toStageId: STAGE,
        dealValue: "1000000000000.00",
      }),
    ).toBe(true);
    expect(
      evaluateConditions([value("gt", "1000000000000.00")], {
        toStageId: STAGE,
        dealValue: "999999999999.99",
      }),
    ).toBe(false);
  });

  it("requires every condition to hold (AND)", () => {
    const conditions = [stage(), value("gte", "20000.00")];
    expect(evaluateConditions(conditions, { toStageId: STAGE, dealValue: "25000.00" })).toBe(true);
    expect(evaluateConditions(conditions, { toStageId: randomUUID(), dealValue: "25000.00" })).toBe(
      false,
    );
    expect(evaluateConditions(conditions, { toStageId: STAGE, dealValue: "100.00" })).toBe(false);
  });
});
