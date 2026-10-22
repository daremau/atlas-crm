import { describe, expect, it } from "vitest";
import {
  activityMetadataSchema,
  createTaskRequestSchema,
  taskListQuerySchema,
  taskSchema,
  taskVersionRequestSchema,
  updateTaskRequestSchema,
} from "./index.js";

const ID = "5b1f7f0e-6a55-4d0a-9d4b-6f0a5d6f3b11";

function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe("createTaskRequestSchema", () => {
  it("trims, blanks an empty description and keeps omitted keys omitted", () => {
    const parsed = createTaskRequestSchema.parse({ title: "  Call Ann ", description: " " });
    expect(parsed).toEqual({ title: "Call Ann", description: null });
  });

  it("accepts every writable field, with null to leave a link or assignee empty", () => {
    const parsed = createTaskRequestSchema.parse({
      title: "T",
      priority: "HIGH",
      dueAt: "2026-11-02T09:00:00+02:00",
      assignedTo: null,
      companyId: ID,
      contactId: null,
      dealId: ID,
    });
    expect(parsed).toMatchObject({ priority: "HIGH", assignedTo: null, companyId: ID });
  });

  it("allows a due date in the past", () => {
    expect(
      createTaskRequestSchema.safeParse({ title: "T", dueAt: "2001-01-01T00:00:00Z" }).success,
    ).toBe(true);
  });

  it("requires a title of 1 to 200 characters", () => {
    expect(messages(createTaskRequestSchema.safeParse({ title: "  " }))).toEqual(["Enter a title"]);
    expect(messages(createTaskRequestSchema.safeParse({ title: "x".repeat(201) }))).toEqual([
      "Title must be 200 characters or fewer",
    ]);
  });

  it("rejects a due date without an offset and an unknown priority", () => {
    expect(
      createTaskRequestSchema.safeParse({ title: "T", dueAt: "2026-11-02T09:00:00" }).success,
    ).toBe(false);
    expect(createTaskRequestSchema.safeParse({ title: "T", priority: "URGENT" }).success).toBe(
      false,
    );
  });

  it.each([
    ["status", "COMPLETED"],
    ["completedAt", "2026-01-01T00:00:00Z"],
    ["createdBy", ID],
    ["version", 3],
    ["organizationId", ID],
  ])("rejects the server-owned key %s (mass assignment)", (key, value) => {
    const result = createTaskRequestSchema.safeParse({ title: "T", [key]: value });
    expect(result.success).toBe(false);
    expect(messages(result)[0]).toMatch(/^Only title, description/);
  });
});

describe("updateTaskRequestSchema", () => {
  it("requires expectedVersion and at least one change", () => {
    expect(updateTaskRequestSchema.safeParse({ title: "T" }).success).toBe(false);
    expect(messages(updateTaskRequestSchema.safeParse({ expectedVersion: 1 }))).toEqual([
      "Change at least one field",
    ]);
    expect(updateTaskRequestSchema.parse({ expectedVersion: 2, dueAt: null })).toEqual({
      expectedVersion: 2,
      dueAt: null,
    });
  });

  it("has no status key: the status changes only through complete and reopen", () => {
    expect(updateTaskRequestSchema.safeParse({ expectedVersion: 1, status: "OPEN" }).success).toBe(
      false,
    );
  });
});

describe("taskVersionRequestSchema", () => {
  it("accepts only expectedVersion", () => {
    expect(taskVersionRequestSchema.parse({ expectedVersion: 4 })).toEqual({ expectedVersion: 4 });
    expect(taskVersionRequestSchema.safeParse({}).success).toBe(false);
    expect(taskVersionRequestSchema.safeParse({ expectedVersion: 1, status: "x" }).success).toBe(
      false,
    );
  });
});

describe("taskListQuerySchema", () => {
  it("defaults to open, active tasks sorted by due date ascending", () => {
    expect(taskListQuerySchema.parse({})).toEqual({
      limit: 25,
      sort: "dueAt",
      dir: "asc",
      status: "open",
      archived: "active",
      overdue: false,
    });
  });

  it("sorts the date columns newest first by default", () => {
    expect(taskListQuerySchema.parse({ sort: "createdAt" }).dir).toBe("desc");
    expect(taskListQuerySchema.parse({ sort: "updatedAt", dir: "asc" }).dir).toBe("asc");
  });

  it.each(["me", "unassigned", ID])("accepts assignedTo=%s", (assignedTo) => {
    expect(taskListQuerySchema.parse({ assignedTo }).assignedTo).toBe(assignedTo);
  });

  it("rejects other assignedTo values", () => {
    expect(messages(taskListQuerySchema.safeParse({ assignedTo: "someone" }))).toEqual([
      "Use me, unassigned or a member id",
    ]);
  });

  it("parses overdue strictly from the query string", () => {
    expect(taskListQuerySchema.parse({ overdue: "true" }).overdue).toBe(true);
    expect(taskListQuerySchema.parse({ overdue: "false" }).overdue).toBe(false);
    expect(taskListQuerySchema.safeParse({ overdue: "yes" }).success).toBe(false);
  });

  it("validates the due-date bounds and caps the page size", () => {
    expect(taskListQuerySchema.safeParse({ dueBefore: "tomorrow" }).success).toBe(false);
    expect(taskListQuerySchema.safeParse({ dueAfter: "2026-11-01T00:00:00.000Z" }).success).toBe(
      true,
    );
    expect(taskListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
  });

  it("drops a blank search", () => {
    expect(taskListQuerySchema.parse({ q: "  " }).q).toBeUndefined();
  });
});

describe("taskSchema", () => {
  it("parses a task with embedded links", () => {
    const task = {
      id: ID,
      title: "T",
      description: null,
      priority: "MEDIUM",
      status: "COMPLETED",
      dueAt: null,
      completedAt: "2026-11-01T10:00:00.000Z",
      assignedTo: ID,
      createdBy: null,
      companyId: ID,
      company: { id: ID, name: "Acme", archived: false },
      contactId: null,
      contact: null,
      dealId: ID,
      deal: { id: ID, name: "Big", archived: true },
      version: 2,
      createdAt: "2026-11-01T09:00:00.000Z",
      updatedAt: "2026-11-01T10:00:00.000Z",
      archivedAt: null,
    };
    expect(taskSchema.parse(task)).toEqual(task);
  });
});

describe("activityMetadataSchema", () => {
  it("knows the task.completed SYSTEM entry", () => {
    expect(
      activityMetadataSchema.parse({ kind: "task.completed", taskId: ID, title: "Send proposal" }),
    ).toEqual({ kind: "task.completed", taskId: ID, title: "Send proposal" });
    expect(activityMetadataSchema.safeParse({ kind: "task.completed", title: "x" }).success).toBe(
      false,
    );
  });
});
