import { describe, expect, it } from "vitest";
import { dashboardSchema } from "./dashboard.js";

const ID = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";

const valid = {
  openValue: "1500.50",
  wonRevenue: "0.00",
  closingThisMonth: 2,
  overdueTasks: 0,
  dealsByStage: [{ stageId: ID, stageName: "Lead", count: 3 }],
  revenueByMonth: [{ month: "2027-03", revenue: "100.00" }],
  recentDeals: [
    {
      id: ID,
      name: "Acme",
      value: "100.00",
      currency: "USD",
      stageName: "Lead",
      updatedAt: "2027-03-01T00:00:00.123456Z",
    },
  ],
  tasksDueSoon: [{ id: ID, title: "Call", dueAt: "2027-03-02T00:00:00Z", assigneeName: null }],
};

describe("dashboardSchema", () => {
  it("accepts a full dashboard payload", () => {
    expect(dashboardSchema.parse(valid)).toEqual(valid);
  });

  it("accepts empty groups", () => {
    expect(
      dashboardSchema.parse({
        ...valid,
        dealsByStage: [],
        revenueByMonth: [],
        recentDeals: [],
        tasksDueSoon: [],
      }),
    ).toBeDefined();
  });

  it("rejects bad money, months, counts and datetimes", () => {
    expect(dashboardSchema.safeParse({ ...valid, openValue: "12.5" }).success).toBe(false);
    expect(
      dashboardSchema.safeParse({
        ...valid,
        revenueByMonth: [{ month: "2027-13", revenue: "0.00" }],
      }).success,
    ).toBe(false);
    expect(dashboardSchema.safeParse({ ...valid, overdueTasks: -1 }).success).toBe(false);
    expect(
      dashboardSchema.safeParse({
        ...valid,
        recentDeals: [{ ...valid.recentDeals[0], updatedAt: "yesterday" }],
      }).success,
    ).toBe(false);
  });
});
