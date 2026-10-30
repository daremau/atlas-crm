import { describe, expect, it } from "vitest";
import {
  archiveDealRequestSchema,
  createDealRequestSchema,
  dealListQuerySchema,
  dealSchema,
  moveDealRequestSchema,
  updateDealRequestSchema,
} from "./index.js";

const ID = "5b1f7f0e-6a55-4d0a-9d4b-6f0a5d6f3b11";

function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe("createDealRequestSchema", () => {
  it("trims, normalises money and keeps omitted keys omitted", () => {
    const parsed = createDealRequestSchema.parse({
      name: "  Big deal ",
      value: "1250.5",
      description: " ",
      expectedCloseDate: "2027-01-31",
    });
    expect(parsed).toEqual({
      name: "Big deal",
      value: "1250.50",
      description: null,
      expectedCloseDate: "2027-01-31",
    });
  });

  it("accepts optional pipeline and stage ids", () => {
    const parsed = createDealRequestSchema.parse({ name: "D", pipelineId: ID, stageId: ID });
    expect(parsed).toMatchObject({ pipelineId: ID, stageId: ID });
  });

  it("rejects money as a JSON number, bad amounts and bad currencies", () => {
    expect(createDealRequestSchema.safeParse({ name: "D", value: 12.5 }).success).toBe(false);
    expect(messages(createDealRequestSchema.safeParse({ name: "D", value: "1.234" }))).toEqual([
      "Enter an amount like 1250 or 1250.50",
    ]);
    expect(createDealRequestSchema.safeParse({ name: "D", currency: "usd" }).success).toBe(false);
  });

  it("needs a name and a real date", () => {
    expect(messages(createDealRequestSchema.safeParse({ name: "  " }))).toEqual([
      "Enter a deal name",
    ]);
    expect(
      createDealRequestSchema.safeParse({ name: "D", expectedCloseDate: "2027-02-30" }).success,
    ).toBe(false);
    expect(
      createDealRequestSchema.parse({ name: "D", expectedCloseDate: "" }).expectedCloseDate,
    ).toBeNull();
  });

  it("rejects server-owned fields", () => {
    for (const key of ["organizationId", "id", "version", "closedAt", "createdAt", "archivedAt"]) {
      const result = createDealRequestSchema.safeParse({ name: "D", [key]: "x" });
      expect(result.success, key).toBe(false);
      expect(messages(result)[0], key).toContain("Only name, description, value");
    }
  });
});

describe("updateDealRequestSchema", () => {
  it("requires expectedVersion and at least one field", () => {
    expect(updateDealRequestSchema.safeParse({ name: "X" }).success).toBe(false);
    expect(messages(updateDealRequestSchema.safeParse({ expectedVersion: 1 }))).toEqual([
      "Change at least one field",
    ]);
    expect(updateDealRequestSchema.parse({ expectedVersion: 2, value: "5" })).toEqual({
      expectedVersion: 2,
      value: "5.00",
    });
  });

  it("has no pipeline or stage keys (D-052) and no closedAt", () => {
    for (const key of ["pipelineId", "stageId", "pipelineStageId", "closedAt", "version"]) {
      expect(
        updateDealRequestSchema.safeParse({ expectedVersion: 1, [key]: ID }).success,
        key,
      ).toBe(false);
    }
  });

  it("clears optional fields with null", () => {
    const parsed = updateDealRequestSchema.parse({
      expectedVersion: 1,
      companyId: null,
      primaryContactId: null,
      ownerId: null,
      expectedCloseDate: null,
      description: null,
    });
    expect(parsed).toMatchObject({ companyId: null, ownerId: null, expectedCloseDate: null });
  });
});

describe("archiveDealRequestSchema", () => {
  it("takes only expectedVersion", () => {
    expect(archiveDealRequestSchema.safeParse({ expectedVersion: 1 }).success).toBe(true);
    expect(archiveDealRequestSchema.safeParse({ expectedVersion: 1, name: "x" }).success).toBe(
      false,
    );
  });
});

describe("dealListQuerySchema", () => {
  it("defaults to newest first, all statuses and active deals", () => {
    expect(dealListQuerySchema.parse({})).toEqual({
      limit: 25,
      sort: "createdAt",
      dir: "desc",
      status: "all",
      archived: "active",
    });
  });

  it("sorts names ascending and values descending by default", () => {
    expect(dealListQuerySchema.parse({ sort: "name" }).dir).toBe("asc");
    expect(dealListQuerySchema.parse({ sort: "value" }).dir).toBe("desc");
  });

  it("caps the page size and validates filters", () => {
    expect(dealListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(dealListQuerySchema.safeParse({ status: "maybe" }).success).toBe(false);
    expect(dealListQuerySchema.safeParse({ stageId: "nope" }).success).toBe(false);
    expect(dealListQuerySchema.parse({ q: "  " }).q).toBeUndefined();
  });

  it("validates value and close-date ranges, including their order", () => {
    expect(
      dealListQuerySchema.parse({
        minValue: "20",
        maxValue: "30.5",
        closeFrom: "2027-01-01",
        closeTo: "2027-12-31",
      }),
    ).toMatchObject({
      minValue: "20.00",
      maxValue: "30.50",
      closeFrom: "2027-01-01",
      closeTo: "2027-12-31",
    });
    for (const query of [
      { minValue: "abc" },
      { maxValue: "1.234" },
      { closeFrom: "2027-13-01" },
      { closeTo: "yesterday" },
      { minValue: "100", maxValue: "20" },
      { closeFrom: "2027-06-01", closeTo: "2027-01-01" },
    ]) {
      expect(dealListQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
  });
});

describe("dealSchema", () => {
  const deal = {
    id: ID,
    name: "D",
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
    pipelineId: ID,
    pipeline: { id: ID, name: "Sales pipeline" },
    stageId: ID,
    stage: { id: ID, name: "Lead", type: "OPEN" },
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    archivedAt: null,
  };

  it("parses a deal and insists on a decimal-string value", () => {
    expect(dealSchema.parse(deal)).toEqual(deal);
    expect(dealSchema.safeParse({ ...deal, value: 1250.5 }).success).toBe(false);
    expect(dealSchema.safeParse({ ...deal, value: "1250.5" }).success).toBe(false);
  });
});

describe("moveDealRequestSchema", () => {
  it("needs a stage uuid and a positive expectedVersion, and nothing else", () => {
    expect(moveDealRequestSchema.parse({ stageId: ID, expectedVersion: 3 })).toEqual({
      stageId: ID,
      expectedVersion: 3,
    });
    expect(moveDealRequestSchema.safeParse({ stageId: "nope", expectedVersion: 3 }).success).toBe(
      false,
    );
    expect(moveDealRequestSchema.safeParse({ stageId: ID }).success).toBe(false);
    expect(moveDealRequestSchema.safeParse({ stageId: ID, expectedVersion: 0 }).success).toBe(
      false,
    );
    expect(
      moveDealRequestSchema.safeParse({ stageId: ID, expectedVersion: 1, pipelineId: ID }).success,
    ).toBe(false);
  });
});
