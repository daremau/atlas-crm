import { describe, expect, it } from "vitest";
import type { Task } from "@atlas/contracts";
import { changedTaskFields, dueInputToIso, toCreateTask } from "./schema";
import { toLocalInputValue } from "./time";

const BASE: Task = {
  id: "7b1e8f3a-2d54-4c1e-9a3b-0f6d5e4c3b2a",
  title: "Call back",
  description: null,
  priority: "MEDIUM",
  status: "OPEN",
  dueAt: null,
  completedAt: null,
  assignedTo: "6c2e9a4b-3e65-5d2f-8b4a-1e7d6f5c4b3a",
  createdBy: "6c2e9a4b-3e65-5d2f-8b4a-1e7d6f5c4b3a",
  companyId: null,
  company: null,
  contactId: null,
  contact: null,
  dealId: null,
  deal: null,
  version: 3,
  createdAt: "2027-03-10T12:00:00.000Z",
  updatedAt: "2027-03-10T12:00:00.000Z",
  archivedAt: null,
};

describe("dueInputToIso", () => {
  it("maps empty to null and local values to instants", () => {
    expect(dueInputToIso("")).toBeNull();
    expect(dueInputToIso("nope")).toBeNull();
    expect(dueInputToIso("2027-03-15T14:30")).toBe(new Date("2027-03-15T14:30").toISOString());
  });
});

describe("changedTaskFields", () => {
  // Validated form output: `nullableText` turns an empty description into null.
  it("is empty when nothing changed, including an untouched due date", () => {
    expect(
      changedTaskFields(BASE, {
        title: "Call back",
        description: null,
        priority: "MEDIUM",
        dueAt: "",
        assignedTo: BASE.assignedTo ?? "",
        companyId: "",
        contactId: "",
        dealId: "",
      }),
    ).toEqual({});
  });

  it("sends only what changed, with null to clear", () => {
    const changes = changedTaskFields(
      {
        ...BASE,
        dueAt: "2027-03-15T14:30:00.000Z",
        companyId: "c",
        company: null,
        assignedTo: "a",
      },
      {
        title: "Call back v2",
        description: null,
        priority: "MEDIUM",
        dueAt: "",
        assignedTo: "",
        companyId: "",
        contactId: "",
        dealId: "",
      },
    );
    expect(changes).toEqual({
      title: "Call back v2",
      dueAt: null,
      assignedTo: null,
      companyId: null,
    });
  });

  it("compares due dates at minute precision", () => {
    // The picker's round-trip drops seconds; the same minute is not a change, in any time zone.
    const input = toLocalInputValue("2027-03-15T14:30:45.000Z");
    expect(
      changedTaskFields(
        { ...BASE, dueAt: "2027-03-15T14:30:45.000Z" },
        {
          title: BASE.title,
          description: null,
          priority: "MEDIUM",
          dueAt: input,
          assignedTo: BASE.assignedTo ?? "",
          companyId: "",
          contactId: "",
          dealId: "",
        },
      ).dueAt,
    ).toBeUndefined();
  });
});

describe("toCreateTask", () => {
  it("omits empty links and keeps the assignee rule", () => {
    expect(
      toCreateTask(
        {
          title: "T",
          description: "",
          priority: "HIGH",
          dueAt: "",
          assignedTo: "",
          companyId: "",
          contactId: "",
          dealId: "",
        },
        true,
      ),
    ).toEqual({
      title: "T",
      description: "",
      priority: "HIGH",
      dueAt: null,
      assignedTo: null,
      companyId: undefined,
      contactId: undefined,
      dealId: undefined,
    });
    // Without `tasks.write.all` the assignee is always the caller: omit it.
    expect(
      toCreateTask(
        {
          title: "T",
          description: "",
          priority: "HIGH",
          dueAt: "2027-03-15T14:30",
          assignedTo: "someone",
          companyId: "",
          contactId: "",
          dealId: "",
        },
        false,
      ).assignedTo,
    ).toBeUndefined();
  });
});
