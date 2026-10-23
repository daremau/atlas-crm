import { describe, expect, it } from "vitest";
import { capabilitiesFor } from "@atlas/contracts";
import { canChooseAssignee, canCreateTask, canEditTask } from "./permissions";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

describe("task permissions", () => {
  const manager = capabilitiesFor("MANAGER");
  const rep = capabilitiesFor("SALES_REP");

  it("lets a manager edit any task and choose the assignee", () => {
    expect(canEditTask(manager, OTHER, ME)).toBe(true);
    expect(canEditTask(manager, null, ME)).toBe(true);
    expect(canChooseAssignee(manager)).toBe(true);
    expect(canCreateTask(manager)).toBe(true);
  });

  it("lets a sales rep edit only their own tasks and keeps the assignee fixed", () => {
    expect(canEditTask(rep, ME, ME)).toBe(true);
    expect(canEditTask(rep, OTHER, ME)).toBe(false);
    expect(canEditTask(rep, null, ME)).toBe(false);
    expect(canChooseAssignee(rep)).toBe(false);
    expect(canCreateTask(rep)).toBe(true);
  });

  it("denies everything without a write capability", () => {
    expect(canEditTask([], ME, ME)).toBe(false);
    expect(canCreateTask([])).toBe(false);
  });
});
