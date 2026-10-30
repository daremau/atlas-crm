import { describe, expect, it } from "vitest";
import type { ApiErrorCode } from "@/lib/api/errors";
import { ApiError } from "@/lib/api/errors";
import { taskFailure, toggleFailure } from "./messages";

function error(code: ApiErrorCode): ApiError {
  return new ApiError({ status: 409, code, detail: "nope" });
}

describe("taskFailure", () => {
  it("maps unknown links and assignees to their fields", () => {
    expect(taskFailure(error("COMPANY_NOT_FOUND"), "save").fieldErrors).toHaveProperty("companyId");
    expect(taskFailure(error("CONTACT_NOT_FOUND"), "save").fieldErrors).toHaveProperty("contactId");
    expect(taskFailure(error("DEAL_NOT_FOUND"), "save").fieldErrors).toHaveProperty("dealId");
    expect(taskFailure(error("ASSIGNEE_NOT_MEMBER"), "save").fieldErrors).toHaveProperty(
      "assignedTo",
    );
  });

  it("marks version conflicts and permission denials", () => {
    expect(taskFailure(error("VERSION_CONFLICT"), "save").conflict).toBe(true);
    expect(taskFailure(error("FORBIDDEN"), "save").formError).toContain("assignee or a manager");
    expect(taskFailure(error("TASK_ARCHIVED"), "save").formError).toContain("archived");
  });
});

describe("toggleFailure", () => {
  it("asks for a retry after a conflict", () => {
    const failed = toggleFailure(error("VERSION_CONFLICT"));
    expect(failed.conflict).toBe(true);
    expect(failed.refresh).toBe(true);
  });

  it("names archived and forbidden failures", () => {
    expect(toggleFailure(error("TASK_ARCHIVED")).refresh).toBe(true);
    expect(toggleFailure(error("FORBIDDEN")).message).toContain("assigned to you");
  });
});
