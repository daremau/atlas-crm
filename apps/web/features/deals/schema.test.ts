import { describe, expect, it } from "vitest";
import type { Deal } from "@atlas/contracts";
import { changedFields, dealFormSchema, dealToFormValues } from "./schema";

const ID = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const PIPELINE = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";
const STAGE = "1c7f7a4e-5f0a-4b0e-8d0e-6a9a2f6a2222";
const NOW = "2026-10-16T12:00:00.000Z";

const deal: Deal = {
  id: ID,
  name: "Renewal",
  description: null,
  value: "1250.50",
  currency: "USD",
  expectedCloseDate: null,
  closedAt: null,
  companyId: null,
  company: null,
  primaryContactId: null,
  primaryContact: null,
  ownerId: null,
  pipelineId: PIPELINE,
  pipeline: { id: PIPELINE, name: "Sales" },
  stageId: STAGE,
  stage: { id: STAGE, name: "Lead", type: "OPEN" },
  version: 3,
  createdAt: NOW,
  updatedAt: NOW,
  archivedAt: null,
};

const parse = (over: Record<string, string> = {}) =>
  dealFormSchema.safeParse({
    ...dealToFormValues(deal, { currency: "USD" }),
    ...over,
  });

describe("dealFormSchema", () => {
  it("accepts the loaded deal as it is", () => {
    expect(parse()).toMatchObject({ success: true, data: { value: "1250.50", name: "Renewal" } });
  });

  it("cleans and pads the amount as text", () => {
    expect(parse({ value: "1,250.5" })).toMatchObject({
      success: true,
      data: { value: "1250.50" },
    });
    expect(parse({ value: "999999999999.99" })).toMatchObject({
      success: true,
      data: { value: "999999999999.99" },
    });
    expect(parse({ value: "" })).toMatchObject({ success: true, data: { value: "0.00" } });
  });

  it("rejects bad amounts with the human message", () => {
    for (const bad of ["1.234", "-5", "abc", "1e3", "1000000000000"]) {
      const result = parse({ value: bad });
      expect(result.success, bad).toBe(false);
      expect(result.error?.issues[0]?.message).toBe("Enter an amount like 1250 or 1250.50");
    }
  });

  it("rejects a bad currency and requires a name", () => {
    expect(parse({ currency: "usd" }).success).toBe(false);
    expect(parse({ name: "  " }).error?.issues[0]?.message).toBe("Enter a deal name");
  });

  it("turns empty pickers into null and validates the date", () => {
    expect(parse()).toMatchObject({ data: { companyId: null, primaryContactId: null } });
    expect(parse({ expectedCloseDate: "tomorrow" }).success).toBe(false);
    expect(parse({ expectedCloseDate: "2027-01-31" })).toMatchObject({
      data: { expectedCloseDate: "2027-01-31" },
    });
  });
});

describe("changedFields", () => {
  it("is empty when nothing changed", () => {
    const parsed = parse();
    expect(parsed.success && changedFields(deal, parsed.data)).toEqual({});
  });

  it("includes only what differs, with a normalised amount", () => {
    const parsed = parse({ value: "1,300", name: "Renewal 2027", companyId: ID });
    expect(parsed.success && changedFields(deal, parsed.data)).toEqual({
      name: "Renewal 2027",
      value: "1300.00",
      companyId: ID,
    });
  });

  it("clears optional fields with null and never sends the stage or pipeline", () => {
    const withDate = { ...deal, expectedCloseDate: "2027-01-31", description: "x" };
    const parsed = dealFormSchema.safeParse({
      ...dealToFormValues(withDate, { currency: "USD" }),
      expectedCloseDate: "",
      description: "",
    });
    const changes = parsed.success ? changedFields(withDate, parsed.data) : {};
    expect(changes).toEqual({ expectedCloseDate: null, description: null });
    expect(changes).not.toHaveProperty("stageId");
    expect(changes).not.toHaveProperty("pipelineId");
  });
});
