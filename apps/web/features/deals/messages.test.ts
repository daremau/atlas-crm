import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api/errors";
import { CONFLICT_MESSAGE, dealFailure } from "./messages";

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
