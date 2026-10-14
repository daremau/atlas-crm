import { describe, expect, it } from "vitest";
import { resolveRequestId } from "./request-id.js";

describe("resolveRequestId", () => {
  it("accepts a well-formed incoming ID", () => {
    expect(resolveRequestId("abc-123_DEF.x:y")).toBe("abc-123_DEF.x:y");
  });

  it("generates a req_ ID when absent", () => {
    expect(resolveRequestId(undefined)).toMatch(/^req_[0-9a-f]{32}$/);
  });

  it("replaces IDs that are too long", () => {
    const id = resolveRequestId("a".repeat(129));
    expect(id).toMatch(/^req_[0-9a-f]{32}$/);
    expect(resolveRequestId("a".repeat(128))).toBe("a".repeat(128));
  });

  it("replaces IDs containing CRLF or other unsafe characters", () => {
    for (const bad of ["abc\r\nSet-Cookie: x=1", "abc\n", "a b", "a/b", "", "<script>"]) {
      expect(resolveRequestId(bad)).toMatch(/^req_[0-9a-f]{32}$/);
    }
  });

  it("replaces array values (repeated headers)", () => {
    expect(resolveRequestId(["a", "b"])).toMatch(/^req_[0-9a-f]{32}$/);
  });

  it("generates unique IDs", () => {
    expect(resolveRequestId(undefined)).not.toBe(resolveRequestId(undefined));
  });
});
