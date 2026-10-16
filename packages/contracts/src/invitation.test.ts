import { describe, expect, it } from "vitest";
import {
  createInvitationRequestSchema,
  invitationPreviewSchema,
  invitationSchema,
  invitationTokenRequestSchema,
} from "./index.js";

describe("createInvitationRequestSchema", () => {
  it("trims and lowercases the email", () => {
    expect(
      createInvitationRequestSchema.parse({ email: "  Ada@Example.COM ", role: "MANAGER" }),
    ).toEqual({ email: "ada@example.com", role: "MANAGER" });
  });

  it("uses human messages", () => {
    const messages = (input: unknown) =>
      createInvitationRequestSchema.safeParse(input).error?.issues.map((i) => i.message);
    expect(messages({ email: "nope", role: "ADMIN" })).toEqual(["Enter a valid email address"]);
    expect(messages({ role: "ADMIN" })).toEqual(["Enter an email address"]);
    expect(messages({ email: "a@b.co", role: "GOD" })).toEqual([
      "Choose a role: Owner, Admin, Manager or Sales rep",
    ]);
    expect(messages({ email: "a@b.co", role: "ADMIN", invitedBy: "x" })).toEqual([
      "Only the email and role can be set",
    ]);
  });
});

describe("invitationTokenRequestSchema", () => {
  const token = "A".repeat(43);
  it("accepts a 43 character base64url token", () => {
    expect(invitationTokenRequestSchema.safeParse({ token }).success).toBe(true);
    expect(invitationTokenRequestSchema.safeParse({ token: `${"a-_".repeat(14)}a` }).success).toBe(
      true,
    );
  });
  it.each([
    ["short", "abc"],
    ["long", "A".repeat(44)],
    ["bad alphabet", `${"A".repeat(42)}+`],
    ["not a string", 5],
  ])("rejects a %s token", (_label, bad) => {
    expect(invitationTokenRequestSchema.safeParse({ token: bad }).success).toBe(false);
  });
  it("rejects extra fields", () => {
    expect(invitationTokenRequestSchema.safeParse({ token, email: "a@b.co" }).success).toBe(false);
  });
});

describe("invitation response schemas", () => {
  it("never expose a token hash", () => {
    expect(Object.keys(invitationSchema.shape)).not.toContain("tokenHash");
    expect(Object.keys(invitationPreviewSchema.shape)).not.toContain("email");
  });
});
