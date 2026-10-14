import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it.each([
    ["/app", "/app"],
    ["/app/x?y=1", "/app/x?y=1"],
    ["/app/deals/1#top", "/app/deals/1"],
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
  ])("rejects %j", (input) => {
    expect(safeNext(input)).toBeNull();
  });

  it("rejects null and undefined", () => {
    expect(safeNext(null)).toBeNull();
    expect(safeNext(undefined)).toBeNull();
  });
});
