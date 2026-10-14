import { describe, expect, it } from "vitest";
import { DomainError } from "../errors/domain-error.js";
import { decodeCursor, encodeCursor } from "./cursor.js";

const id = "5b1f7f0e-6a55-4d0a-9d4b-6f0a5d6f3b11";
const b64 = (value: unknown): string =>
  Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

describe("cursor", () => {
  it("round-trips, including awkward names", () => {
    for (const name of ["Acme", 'We "quote", (parens) \\ and ünïcode', ""]) {
      expect(decodeCursor(encodeCursor({ name, id }))).toEqual({ name, id });
    }
  });

  it("is url-safe", () => {
    expect(encodeCursor({ name: "???>>>", id })).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ["garbage", "%%%not-a-cursor"],
    ["not json", b64("hello")],
    ["json array", b64([1, 2])],
    ["missing id", b64({ name: "x" })],
    ["wrong type for name", b64({ name: 5, id })],
    ["id not a uuid", b64({ name: "x", id: "nope" })],
    ["extra key", b64({ name: "x", id, extra: true })],
  ])("rejects %s with VALIDATION_FAILED", (_label, raw) => {
    try {
      decodeCursor(raw);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VALIDATION_FAILED");
    }
  });
});
