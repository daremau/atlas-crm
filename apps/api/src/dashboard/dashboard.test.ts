import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { dashboardSchema, problemDetailsSchema } from "@atlas/contracts";
import type { Dashboard } from "@atlas/contracts";
import { createTestApp, httpServer, mintToken } from "../../test/support/test-app.js";
import type { TestApp } from "../../test/support/test-app.js";
import { DomainError } from "../common/errors/domain-error.js";

const ORG_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const BASE = `/api/v1/organizations/${ORG_ID}/dashboard`;

const ID = "11111111-1111-4111-8111-111111111111";

const RESULT: Dashboard = {
  openValue: "1500.00",
  wonRevenue: "250.00",
  closingThisMonth: 1,
  overdueTasks: 2,
  dealsByStage: [{ stageId: ID, stageName: "Lead", count: 2 }],
  revenueByMonth: [{ month: "2027-03", revenue: "250.00" }],
  recentDeals: [
    {
      id: ID,
      name: "Acme",
      value: "1500.00",
      currency: "USD",
      stageName: "Lead",
      updatedAt: "2027-03-01T00:00:00.000000Z",
    },
  ],
  tasksDueSoon: [
    { id: ID, title: "Call", dueAt: "2027-03-02T00:00:00.000000Z", assigneeName: null },
  ],
};

let t: TestApp;
let token: string;
const auth = () => ({ Authorization: `Bearer ${token}` });
const api = () => request(httpServer(t.app));

beforeAll(async () => {
  t = await createTestApp();
  token = await mintToken(t.keys.privateKey);
});
afterAll(async () => {
  await t.app.close();
});
beforeEach(() => {
  t.logs.clear();
  t.membership.findRole.mockReset().mockResolvedValue("OWNER");
  t.dashboard.get.mockReset().mockResolvedValue(RESULT);
});

describe("GET /organizations/:orgId/dashboard", () => {
  it("returns the contract-validated aggregates for the route's organization", async () => {
    const res = await api().get(BASE).set(auth());
    expect(res.status).toBe(200);
    expect(dashboardSchema.parse(res.body)).toEqual(RESULT);
    expect(t.dashboard.get).toHaveBeenCalledOnce();
    expect(t.dashboard.get.mock.calls[0]?.[1]).toBe(ORG_ID);
  });

  it("answers 404 with validated Problem Details when the repository misses", async () => {
    t.dashboard.get.mockRejectedValueOnce(new DomainError("NOT_FOUND"));
    const res = await api().get(BASE).set(auth());
    expect(res.status).toBe(404);
    expect(problemDetailsSchema.parse(res.body).code).toBe("NOT_FOUND");
  });
});
