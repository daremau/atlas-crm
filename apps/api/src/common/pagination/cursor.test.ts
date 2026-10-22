import { describe, expect, it } from "vitest";
import { DomainError } from "../errors/domain-error.js";
import {
  decodeCreatedAtIdCursor,
  decodeNameIdCursor,
  decodeOccurredAtIdCursor,
  encodeOccurredAtIdCursor,
  decodeSortedCursor,
  encodeSortedCursor,
  encodeCreatedAtIdCursor,
  encodeNameIdCursor,
} from "./cursor.js";

const id = "5b1f7f0e-6a55-4d0a-9d4b-6f0a5d6f3b11";
const b64 = (value: unknown): string =>
  Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

describe("cursor", () => {
  it("round-trips, including awkward names", () => {
    for (const name of ["Acme", 'We "quote", (parens) \\ and ünïcode', ""]) {
      expect(decodeNameIdCursor(encodeNameIdCursor({ name, id }))).toEqual({ name, id });
    }
  });

  it("is url-safe", () => {
    expect(encodeNameIdCursor({ name: "???>>>", id })).toMatch(/^[A-Za-z0-9_-]+$/);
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
      decodeNameIdCursor(raw);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VALIDATION_FAILED");
    }
  });
});

describe("created-at cursor", () => {
  const createdAt = "2026-10-15T12:00:00.123456+00:00";

  it("round-trips, keeping microsecond precision", () => {
    expect(decodeCreatedAtIdCursor(encodeCreatedAtIdCursor({ createdAt, id }))).toEqual({
      createdAt,
      id,
    });
  });

  it.each([
    ["garbage", "%%%not-a-cursor"],
    ["a name/id cursor", b64({ name: "x", id })],
    ["not a date", b64({ createdAt: "yesterday", id })],
    ["id not a uuid", b64({ createdAt, id: "nope" })],
    ["extra key", b64({ createdAt, id, extra: 1 })],
    ["missing id", b64({ createdAt })],
  ])("rejects %s with VALIDATION_FAILED", (_label, raw) => {
    try {
      decodeCreatedAtIdCursor(raw);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VALIDATION_FAILED");
    }
  });

  it("is not interchangeable with the name/id cursor", () => {
    expect(() => decodeNameIdCursor(encodeCreatedAtIdCursor({ createdAt, id }))).toThrow(
      DomainError,
    );
  });
});

describe("sorted cursor", () => {
  const stamp = "2026-10-16T01:20:00.123456+00:00";

  it("round-trips a name and a microsecond timestamp", () => {
    const byName = { sort: "name", dir: "asc", value: 'A "b" \\ ü', id } as const;
    const byDate = { sort: "createdAt", dir: "desc", value: stamp, id } as const;
    expect(decodeSortedCursor(encodeSortedCursor(byName))).toEqual(byName);
    expect(decodeSortedCursor(encodeSortedCursor(byDate))).toEqual(byDate);
  });

  it("round-trips an exact money string for the value sort (deals)", () => {
    const byValue = { sort: "value", dir: "desc", value: "999999999999.99", id } as const;
    expect(decodeSortedCursor(encodeSortedCursor(byValue))).toEqual(byValue);
  });

  it.each([
    [
      "a timestamp sort with a non-timestamp value",
      { sort: "updatedAt", dir: "asc", value: "x", id },
    ],
    ["a value sort with a non-money value", { sort: "value", dir: "asc", value: "1e3", id }],
    ["a value sort with a timestamp", { sort: "value", dir: "asc", value: stamp, id }],
    ["an unknown direction", { sort: "name", dir: "up", value: "x", id }],
    ["an extra key", { sort: "name", dir: "asc", value: "x", id, extra: 1 }],
    ["a missing id", { sort: "name", dir: "asc", value: "x" }],
    ["a foreign (name,id) cursor", { name: "x", id }],
  ])("rejects %s with a 400 validation error", (_label, payload) => {
    try {
      decodeSortedCursor(b64(payload));
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VALIDATION_FAILED");
    }
  });
});

describe("occurred-at cursor", () => {
  const occurredAt = "2026-10-15T12:00:00.123456+00:00";

  it("round-trips, keeping microsecond precision", () => {
    expect(decodeOccurredAtIdCursor(encodeOccurredAtIdCursor({ occurredAt, id }))).toEqual({
      occurredAt,
      id,
    });
  });

  it.each([
    ["garbage", "%%%not-a-cursor"],
    ["a created-at cursor", b64({ createdAt: occurredAt, id })],
    ["not a date", b64({ occurredAt: "yesterday", id })],
    ["id not a uuid", b64({ occurredAt, id: "nope" })],
    ["an injected filter", b64({ occurredAt: "2026-01-01T00:00:00Z),id.gt.0", id })],
    ["extra key", b64({ occurredAt, id, extra: 1 })],
  ])("rejects %s with VALIDATION_FAILED", (_label, raw) => {
    expect(() => decodeOccurredAtIdCursor(raw)).toThrow(DomainError);
  });
});
