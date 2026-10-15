import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api/errors";
import { memberActionMessage } from "./messages";

const err = (code: ApiError["code"], status: number) =>
  new ApiError({ status, code, requestId: "req_abc", detail: "raw server text" });

describe("memberActionMessage", () => {
  it("explains LAST_OWNER in plain language", () => {
    expect(memberActionMessage(err("LAST_OWNER", 409), "change")).toBe(
      "An organization must keep at least one owner. Make someone else an owner first.",
    );
  });

  it("includes the reference for forbidden and unexpected errors", () => {
    expect(memberActionMessage(err("FORBIDDEN", 403), "change")).toContain("Reference: req_abc");
    expect(memberActionMessage(err("INTERNAL_ERROR", 500), "remove")).toBe(
      "We could not remove that member. Please try again. (Reference: req_abc)",
    );
  });

  it("never echoes raw server text", () => {
    for (const code of ["FORBIDDEN", "NOT_FOUND", "INTERNAL_ERROR", "LAST_OWNER"] as const) {
      expect(memberActionMessage(err(code, 400), "change")).not.toContain("raw server text");
    }
  });
});
