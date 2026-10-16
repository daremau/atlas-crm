import { describe, expect, it } from "vitest";
import { authLinkHref } from "./auth-links";

describe("authLinkHref", () => {
  it("keeps a valid next target", () => {
    expect(authLinkHref("/sign-up", "/invite?token=abc_-")).toBe(
      "/sign-up?next=%2Finvite%3Ftoken%3Dabc_-",
    );
    expect(authLinkHref("/sign-in", "/app/settings/members")).toBe(
      "/sign-in?next=%2Fapp%2Fsettings%2Fmembers",
    );
  });

  it("drops anything that safeNext rejects", () => {
    expect(authLinkHref("/sign-in", "https://evil.com")).toBe("/sign-in");
    expect(authLinkHref("/sign-in", undefined)).toBe("/sign-in");
  });
});
