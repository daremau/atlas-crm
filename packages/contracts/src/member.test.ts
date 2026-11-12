import { describe, expect, it } from "vitest";
import { memberPageSchema, memberSchema, updateMemberRoleRequestSchema } from "./index.js";

const member = {
  userId: "5b1f7f0e-6a55-4d0a-9d4b-6f0a5d6f3b11",
  displayName: "Ada",
  avatarUrl: null,
  role: "ADMIN",
  joinedAt: "2026-10-14T12:00:00.000Z",
};

describe("memberSchema", () => {
  it("accepts a member and a page of members", () => {
    expect(memberSchema.safeParse(member).success).toBe(true);
    expect(memberPageSchema.safeParse({ items: [member], nextCursor: null }).success).toBe(true);
  });

  it("rejects an unknown role", () => {
    expect(memberSchema.safeParse({ ...member, role: "GOD" }).success).toBe(false);
  });
});

describe("updateMemberRoleRequestSchema", () => {
  const messages = (input: unknown) =>
    updateMemberRoleRequestSchema.safeParse(input).error?.issues.map((i) => i.message);

  it("accepts every role", () => {
    for (const role of ["OWNER", "ADMIN", "MANAGER", "SALES_REP"]) {
      expect(updateMemberRoleRequestSchema.parse({ role })).toEqual({ role });
    }
  });

  it("uses human messages", () => {
    expect(messages({ role: "GOD" })).toEqual([
      "Choose a role: Owner, Admin, Manager or Sales rep",
    ]);
    expect(messages({})).toEqual(["Choose a role: Owner, Admin, Manager or Sales rep"]);
    expect(messages({ role: "ADMIN", userId: "x" })).toEqual(["Only the role can be changed"]);
  });

  it("falls back to the default message for non-shape issues", () => {
    const issues = updateMemberRoleRequestSchema.safeParse({ role: 5 }).error?.issues ?? [];
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((issue) => issue.message !== "Only the role can be changed")).toBe(true);
  });

  it("customizes the shape message", () => {
    const shape = updateMemberRoleRequestSchema.safeParse({ role: "ADMIN", userId: "x" }).error
      ?.issues;
    expect(shape?.map((issue) => issue.message)).toEqual(["Only the role can be changed"]);
  });
});
