import { describe, expect, it } from "vitest";
import { capabilitiesFor } from "@atlas/contracts";
import { canChooseDealOwner, canCreateDeal, canEditDeal } from "./permissions";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

describe("deal permissions", () => {
  const manager = capabilitiesFor("MANAGER");
  const rep = capabilitiesFor("SALES_REP");

  it("lets a manager edit any deal and choose the owner", () => {
    expect(canEditDeal(manager, OTHER, ME)).toBe(true);
    expect(canEditDeal(manager, null, ME)).toBe(true);
    expect(canChooseDealOwner(manager)).toBe(true);
    expect(canCreateDeal(manager)).toBe(true);
  });

  it("lets a sales rep edit only their own deals and keeps the owner fixed", () => {
    expect(canEditDeal(rep, ME, ME)).toBe(true);
    expect(canEditDeal(rep, OTHER, ME)).toBe(false);
    expect(canEditDeal(rep, null, ME)).toBe(false);
    expect(canChooseDealOwner(rep)).toBe(false);
    expect(canCreateDeal(rep)).toBe(true);
  });

  it("denies everything without a write capability", () => {
    expect(canEditDeal([], ME, ME)).toBe(false);
    expect(canCreateDeal([])).toBe(false);
  });
});
