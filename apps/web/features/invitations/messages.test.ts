import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api/errors";
import type { ApiErrorCode } from "../../lib/api/errors";
import {
  createInvitationFailure,
  inviteProblemCopy,
  inviteProblemFor,
  revokeInvitationMessage,
} from "./messages";

const err = (code: ApiErrorCode, requestId?: string) =>
  new ApiError({ status: 409, code, requestId });

describe("createInvitationFailure", () => {
  it("puts duplicate and existing-member errors on the email field", () => {
    expect(createInvitationFailure(err("INVITATION_ALREADY_PENDING")).fieldErrors?.email).toMatch(
      /already has a pending invitation/,
    );
    expect(createInvitationFailure(err("ALREADY_MEMBER")).fieldErrors?.email).toMatch(
      /already a member/,
    );
  });

  it("never shows raw codes and includes the reference for unknown failures", () => {
    const failure = createInvitationFailure(err("INTERNAL_ERROR", "req_1"));
    expect(failure.formError).toContain("req_1");
    expect(JSON.stringify(failure)).not.toContain("INTERNAL_ERROR");
  });
});

describe("invitee problems", () => {
  it.each([
    ["INVITATION_EXPIRED", "expired"],
    ["INVITATION_ALREADY_USED", "used"],
    ["INVITATION_NOT_FOUND", "not_found"],
    ["INVITATION_EMAIL_MISMATCH", "mismatch"],
    ["ALREADY_MEMBER", "member"],
    ["INTERNAL_ERROR", "error"],
  ] as const)("maps %s to %s", (code, problem) => {
    expect(inviteProblemFor(err(code))).toBe(problem);
  });

  it("explains the mismatch without revealing an address", () => {
    const { message } = inviteProblemCopy("mismatch");
    expect(message).toBe(
      "This invitation was sent to a different email address. Sign in with that account.",
    );
    expect(message).not.toContain("@");
  });
});

describe("revokeInvitationMessage", () => {
  it("explains a race with acceptance", () => {
    expect(revokeInvitationMessage(err("INVITATION_ALREADY_USED"))).toMatch(/just accepted/);
  });
});
