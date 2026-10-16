import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it.each([
    ["/app", "/app"],
    ["/app/x?y=1", "/app/x?y=1"],
    ["/app/deals/1#top", "/app/deals/1"],
    ["/invite?token=abcDEF123_-", "/invite?token=abcDEF123_-"],
    ["/invite?token=abcDEF123_-#frag", "/invite?token=abcDEF123_-"],
  ])("accepts %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([
    "//evil.com",
    "/\\evil.com",
    "/app\\..\\evil",
    "https://evil.com",
    "javascript:alert(1)",
    "/sign-in",
    "/application",
    "/other",
    "app",
    "",
    "/app/\nx",
    "/invitex?token=abc",
    "/invite",
    "/invite?",
    "/invite?token=",
    "/invite?token=abc&next=/evil",
    "/invite?foo=bar&token=abc",
    "/invite?token=a%2Fb",
    "/invite/x?token=abc",
    "//invite?token=abc",
    "https://atlas.example/invite?token=abc",
  ])("rejects %j", (input) => {
    expect(safeNext(input)).toBeNull();
  });

  it("rejects null and undefined", () => {
    expect(safeNext(null)).toBeNull();
    expect(safeNext(undefined)).toBeNull();
  });
});
