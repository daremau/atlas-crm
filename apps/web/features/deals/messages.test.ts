import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api/errors";
import { CONFLICT_MESSAGE, dealFailure, moveFailure } from "./messages";

const failure = (
  code: ApiError["code"],
  extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {},
) => new ApiError({ status: 422, code, ...extra });

describe("dealFailure", () => {
  it("maps each reference error to its own field", () => {
    expect(dealFailure(failure("COMPANY_NOT_FOUND"), "save").fieldErrors?.companyId).toMatch(
      /could not be found/,
    );
    expect(dealFailure(failure("CONTACT_NOT_FOUND"), "save").fieldErrors?.primaryContactId).toMatch(
      /could not be found/,
    );
    expect(dealFailure(failure("PIPELINE_NOT_FOUND"), "save").fieldErrors?.pipelineId).toMatch(
      /could not be found/,
    );
    expect(dealFailure(failure("STAGE_NOT_IN_PIPELINE"), "save").fieldErrors?.stageId).toMatch(
      /not part of the chosen pipeline/,
    );
    expect(dealFailure(failure("OWNER_NOT_MEMBER"), "save").fieldErrors?.ownerId).toMatch(
      /no longer a member/,
    );
  });

  it("flags a version conflict with the human message", () => {
    expect(dealFailure(failure("VERSION_CONFLICT"), "save")).toEqual({
      ok: false,
      conflict: true,
      formError: CONFLICT_MESSAGE,
    });
  });

  it("explains a refusal in plain words", () => {
    expect(dealFailure(failure("FORBIDDEN"), "save").formError).toMatch(/owner or a manager/);
  });

  it("keeps API field messages for validation errors and adds the reference otherwise", () => {
    const withFields = failure("VALIDATION_FAILED", {
      errors: [{ path: "value", message: "Enter an amount like 1250 or 1250.50" }],
    });
    expect(dealFailure(withFields, "save").fieldErrors).toEqual({
      value: "Enter an amount like 1250 or 1250.50",
    });
    const plain = failure("VALIDATION_FAILED", { requestId: "req_1" });
    expect(dealFailure(plain, "save").formError).toBe(
      "Check the details and try again. (Reference: req_1)",
    );
  });

  it("never shows raw API text for unexpected errors", () => {
    const result = dealFailure(
      failure("INTERNAL_ERROR", { detail: "secret", requestId: "req_2" }),
      "archive",
    );
    expect(result.formError).toBe(
      "We could not archive the deal. Please try again. (Reference: req_2)",
    );
  });
});

describe("moveFailure", () => {
  it("explains a conflict and asks for a refresh", () => {
    const result = moveFailure(failure("VERSION_CONFLICT"));
    expect(result.message).toMatch(/changed by someone else/);
    expect(result.refresh).toBe(true);
  });

  it("covers the other known codes", () => {
    expect(moveFailure(failure("DEAL_ARCHIVED")).message).toBe(
      "This deal was archived, so it can't be moved.",
    );
    expect(moveFailure(failure("FORBIDDEN"))).toEqual({
      message: "You can only move deals you own.",
      refresh: false,
    });
    expect(moveFailure(failure("NOT_FOUND"))).toEqual({
      message: "This deal no longer exists.",
      refresh: true,
    });
    expect(moveFailure(failure("STAGE_NOT_IN_PIPELINE")).refresh).toBe(true);
  });

  it("falls back to a generic message with the request id", () => {
    const result = moveFailure(failure("INTERNAL_ERROR", { requestId: "req-1" }));
    expect(result.message).toBe("We could not move the deal. Please try again. (Reference: req-1)");
    expect(result.refresh).toBe(false);
  });
});
