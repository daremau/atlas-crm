import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api/errors";
import { CONFLICT_MESSAGE, companyFailure } from "./messages";

const failure = (
  code: ApiError["code"],
  extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {},
) => new ApiError({ status: 400, code, ...extra });

describe("companyFailure", () => {
  it("puts a duplicate domain on the domain field", () => {
    expect(companyFailure(failure("COMPANY_DOMAIN_TAKEN"), "save").fieldErrors).toEqual({
      domain: "Another company already uses this domain.",
    });
  });

  it("puts a non-member owner on the owner field", () => {
    expect(companyFailure(failure("OWNER_NOT_MEMBER"), "save").fieldErrors?.ownerId).toMatch(
      /no longer a member/,
    );
  });

  it("flags a version conflict with the human message", () => {
    expect(companyFailure(failure("VERSION_CONFLICT"), "save")).toEqual({
      ok: false,
      conflict: true,
      formError: CONFLICT_MESSAGE,
    });
  });

  it("maps validation issues for known fields only", () => {
    const result = companyFailure(
      failure("VALIDATION_FAILED", {
        errors: [
          { path: "domain", message: "Enter a domain like acme.com" },
          { path: "bogus", message: "ignored" },
        ],
      }),
      "save",
    );
    expect(result.fieldErrors).toEqual({ domain: "Enter a domain like acme.com" });
  });

  it("never leaks raw text for unknown failures and keeps the reference", () => {
    const result = companyFailure(
      failure("INTERNAL_ERROR", { detail: "pg: relation exploded", requestId: "req_abc" }),
      "archive",
    );
    expect(result.formError).toBe(
      "We could not archive the company. Please try again. (Reference: req_abc)",
    );
    expect(result.formError).not.toContain("pg:");
  });
});
