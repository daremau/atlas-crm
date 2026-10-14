import { describe, expect, it } from "vitest";
import { ERROR_CODES, meResponseSchema, problemDetailsSchema, problemType } from "./index.js";
import type { ErrorCode } from "./index.js";

describe("ERROR_CODES", () => {
  it("gives every code a 4xx/5xx status and a title", () => {
    for (const [code, entry] of Object.entries(ERROR_CODES)) {
      expect(entry.status, code).toBeGreaterThanOrEqual(400);
      expect(entry.status, code).toBeLessThan(600);
      expect(entry.title.length, code).toBeGreaterThan(0);
    }
  });

  it("builds kebab-case problem type URLs", () => {
    expect(problemType("AUTH_INVALID_TOKEN")).toBe(
      "https://atlas.local/problems/auth-invalid-token",
    );
    for (const code of Object.keys(ERROR_CODES) as ErrorCode[]) {
      expect(problemType(code)).toMatch(/^https:\/\/atlas\.local\/problems\/[a-z]+(-[a-z]+)*$/);
    }
  });
});

describe("problemDetailsSchema", () => {
  const valid = {
    type: problemType("VALIDATION_FAILED"),
    title: "Validation failed",
    status: 400,
    code: "VALIDATION_FAILED",
    requestId: "req_abc",
    errors: [{ path: "email", message: "Invalid email" }],
  };

  it("accepts a valid body", () => {
    expect(problemDetailsSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects unknown codes, 2xx statuses and missing requestId", () => {
    expect(problemDetailsSchema.safeParse({ ...valid, code: "NOPE" }).success).toBe(false);
    expect(problemDetailsSchema.safeParse({ ...valid, status: 200 }).success).toBe(false);
    expect(problemDetailsSchema.safeParse({ ...valid, requestId: undefined }).success).toBe(false);
  });
});

describe("meResponseSchema", () => {
  const valid = {
    id: "5b1f7f0e-6a55-4d0a-9d4b-6f0a5d6f3b11",
    email: "a@example.com",
    displayName: "A",
    avatarUrl: null,
  };

  it("accepts a valid body", () => {
    expect(meResponseSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects a non-uuid id", () => {
    expect(meResponseSchema.safeParse({ ...valid, id: "1" }).success).toBe(false);
  });
});
