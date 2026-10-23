import { describe, expect, it } from "vitest";
import {
  clearTaskFilters,
  DEFAULT_PARAMS,
  hasActiveTaskFilters,
  parseTaskListParams,
  taskListHref,
  toApiQuery,
  toggleTaskSort,
  withTaskChange,
} from "./list-params";

const ID = "7b1e8f3a-2d54-4c1e-9a3b-0f6d5e4c3b2a";
const ME = "6c2e9a4b-3e65-5d2f-8b4a-1e7d6f5c4b3a";
const NOW = new Date("2027-03-15T12:00:00.000Z");

describe("parseTaskListParams", () => {
  it("defaults to the My tab with due-date order", () => {
    expect(parseTaskListParams({})).toEqual({
      tab: "my",
      q: undefined,
      sort: "dueAt",
      dir: "asc",
      assignee: undefined,
      archived: "active",
      companyId: undefined,
      contactId: undefined,
      dealId: undefined,
      cursor: undefined,
    });
  });

  it("keeps valid values and drops each invalid one on its own", () => {
    expect(
      parseTaskListParams({ tab: "overdue", sort: "nope", q: "x".repeat(300), assignee: "x" }),
    ).toEqual({ ...DEFAULT_PARAMS, tab: "overdue" });
    expect(parseTaskListParams({ tab: "nope" }).tab).toBe("my");
    expect(parseTaskListParams({ assignee: "me" }).assignee).toBe("me");
    expect(parseTaskListParams({ assignee: ID }).assignee).toBe(ID);
  });

  it("reads the first of repeated keys and ignores empty ones", () => {
    expect(parseTaskListParams({ q: ["a", "b"] }).q).toBe("a");
    expect(parseTaskListParams({ assignee: "" }).assignee).toBeUndefined();
  });
});

describe("task tab changes", () => {
  it("switching tabs resets the sort and drops the cursor", () => {
    const params = {
      ...DEFAULT_PARAMS,
      sort: "createdAt" as const,
      dir: "desc" as const,
      cursor: "c",
    };
    expect(withTaskChange(params, { tab: "completed" })).toEqual({
      ...params,
      tab: "completed",
      sort: "updatedAt",
      dir: "desc",
      cursor: undefined,
    });
    expect(withTaskChange(params, { cursor: "c2" }).cursor).toBe("c2");
  });

  it("toggling the sort column flips the direction", () => {
    expect(toggleTaskSort(DEFAULT_PARAMS, "dueAt")).toEqual({
      ...DEFAULT_PARAMS,
      dir: "desc",
    });
    expect(toggleTaskSort(DEFAULT_PARAMS, "createdAt").sort).toBe("createdAt");
  });

  it("rounds-trips through the href", () => {
    expect(taskListHref(DEFAULT_PARAMS)).toBe("/app/tasks");
    expect(taskListHref({ ...DEFAULT_PARAMS, tab: "overdue", q: "a b" })).toBe(
      "/app/tasks?tab=overdue&q=a+b",
    );
  });

  it("clears only the filters", () => {
    const params = { ...DEFAULT_PARAMS, tab: "overdue" as const, q: "x", assignee: "me" };
    expect(hasActiveTaskFilters(params)).toBe(true);
    expect(hasActiveTaskFilters(DEFAULT_PARAMS)).toBe(false);
    expect(clearTaskFilters(params)).toEqual({ ...params, q: undefined, assignee: undefined });
  });
});

const DEAL = "7f9c2b1e-4a5d-4c3b-9e8f-1a2b3c4d5e6f";

describe("toApiQuery", () => {
  it("resolves the My tab to the caller with open status", () => {
    const query = toApiQuery(DEFAULT_PARAMS, ME, 25, NOW);
    expect(query.get("assignedTo")).toBe(ME);
    expect(query.get("status")).toBe("open");
    expect(query.get("overdue")).toBeNull();
  });

  it("maps overdue to the overdue flag and resolves me", () => {
    const query = toApiQuery({ ...DEFAULT_PARAMS, tab: "overdue", assignee: "me" }, ME, 25, NOW);
    expect(query.get("overdue")).toBe("true");
    expect(query.get("assignedTo")).toBe(ME);
    expect(query.get("status")).toBe("open");
  });

  it("maps the All Open tab to open tasks of anyone, narrowed by an assignee filter", () => {
    const anyone = toApiQuery({ ...DEFAULT_PARAMS, tab: "open", dealId: DEAL }, ME, 25, NOW);
    expect(anyone.get("status")).toBe("open");
    expect(anyone.get("assignedTo")).toBeNull();
    expect(anyone.get("dealId")).toBe(DEAL);
    const mine = toApiQuery({ ...DEFAULT_PARAMS, tab: "open", assignee: "me" }, ME, 25, NOW);
    expect(mine.get("assignedTo")).toBe(ME);
  });

  it("maps due-soon to a seven-day window from now", () => {
    const query = toApiQuery({ ...DEFAULT_PARAMS, tab: "due-soon" }, ME, 25, NOW);
    expect(query.get("status")).toBe("open");
    expect(query.get("dueAfter")).toBe("2027-03-15T12:00:00.000Z");
    expect(query.get("dueBefore")).toBe("2027-03-22T12:00:00.000Z");
  });

  it("maps completed to completed status", () => {
    const query = toApiQuery({ ...DEFAULT_PARAMS, tab: "completed" }, ME, 25, NOW);
    expect(query.get("status")).toBe("completed");
    expect(query.get("overdue")).toBeNull();
    expect(query.get("dueAfter")).toBeNull();
  });
});
