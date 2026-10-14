import { describe, expect, it } from "vitest";
import { signInSchema, signUpSchema } from "./schemas";

const base = { displayName: "Ada", email: "ada@example.com", password: "password1" };

describe("signUpSchema", () => {
  it.each([
    [0, false],
    [1, true],
    [100, true],
    [101, false],
  ])("display name length %i valid=%s", (length, valid) => {
    const result = signUpSchema.safeParse({ ...base, displayName: "a".repeat(length) });
    expect(result.success).toBe(valid);
  });

  it("rejects a whitespace-only display name", () => {
    expect(signUpSchema.safeParse({ ...base, displayName: "   " }).success).toBe(false);
  });

  it.each([
    [7, false],
    [8, true],
    [72, true],
    [73, false],
  ])("password length %i valid=%s", (length, valid) => {
    expect(signUpSchema.safeParse({ ...base, password: "p".repeat(length) }).success).toBe(valid);
  });

  it("trims and lowercases the email", () => {
    const result = signUpSchema.parse({ ...base, email: "  Ada@Example.COM " });
    expect(result.email).toBe("ada@example.com");
  });

  it("rejects an invalid email", () => {
    expect(signUpSchema.safeParse({ ...base, email: "nope" }).success).toBe(false);
  });
});

describe("signInSchema", () => {
  it("trims and lowercases the email", () => {
    expect(signInSchema.parse({ email: " A@B.io ", password: "x" }).email).toBe("a@b.io");
  });

  it("requires a password", () => {
    expect(signInSchema.safeParse({ email: "a@b.io", password: "" }).success).toBe(false);
  });
});
