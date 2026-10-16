import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api/errors";
import { CONFLICT_MESSAGE, UNARCHIVE_EMAIL_TAKEN, contactFailure } from "./messages";

const failure = (
  code: ApiError["code"],
  extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {},
) => new ApiError({ status: 400, code, ...extra });

describe("contactFailure", () => {
  it("puts a duplicate email on the email field when saving", () => {
    expect(contactFailure(failure("CONTACT_EMAIL_TAKEN"), "save").fieldErrors).toEqual({
      email: "A contact with this email already exists",
    });
  });

  it("explains an email clash when restoring an archived contact", () => {
    expect(contactFailure(failure("CONTACT_EMAIL_TAKEN"), "unarchive")).toEqual({
      ok: false,
      formError: UNARCHIVE_EMAIL_TAKEN,
    });
  });

  it("puts a missing company and a non-member owner on their own fields", () => {
    expect(contactFailure(failure("COMPANY_NOT_FOUND"), "save").fieldErrors?.companyId).toMatch(
      /could not be found/,
    );
    expect(contactFailure(failure("OWNER_NOT_MEMBER"), "save").fieldErrors?.ownerId).toMatch(
      /no longer a member/,
    );
  });

  it("flags a version conflict with the human message", () => {
    expect(contactFailure(failure("VERSION_CONFLICT"), "save")).toEqual({
      ok: false,
      conflict: true,
      formError: CONFLICT_MESSAGE,
    });
  });

  it("maps validation issues for known fields only, else a generic message with a reference", () => {
    const known = contactFailure(
      failure("VALIDATION_FAILED", {
        errors: [
          { path: "email", message: "Enter a valid email address" },
          { path: "bogus", message: "ignored" },
        ],
      }),
      "save",
    );
    expect(known.fieldErrors).toEqual({ email: "Enter a valid email address" });

    const unknown = contactFailure(
      failure("VALIDATION_FAILED", { requestId: "req_1", errors: [{ path: "x", message: "y" }] }),
      "save",
    );
    expect(unknown.formError).toBe("Check the details and try again. (Reference: req_1)");
  });

  it("never shows raw API text for unexpected failures", () => {
    const result = contactFailure(
      failure("INTERNAL_ERROR", { detail: "pg exploded", requestId: "req_9" }),
      "archive",
    );
    expect(result.formError).toBe(
      "We could not archive the contact. Please try again. (Reference: req_9)",
    );
    expect(JSON.stringify(result)).not.toContain("pg exploded");
  });
});
