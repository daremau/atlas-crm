import { describe, expect, it } from "vitest";
import { assignableRoles, canManageMember, canManageMembers, initials } from "./permissions";

describe("member permissions (UX mirror)", () => {
  it("only owners and admins see management controls", () => {
    expect(canManageMembers("OWNER")).toBe(true);
    expect(canManageMembers("ADMIN")).toBe(true);
    expect(canManageMembers("MANAGER")).toBe(false);
    expect(canManageMembers("SALES_REP")).toBe(false);
  });

  it("only owners may manage owner rows", () => {
    expect(canManageMember("OWNER", "OWNER")).toBe(true);
    expect(canManageMember("ADMIN", "OWNER")).toBe(false);
    expect(canManageMember("ADMIN", "SALES_REP")).toBe(true);
    expect(canManageMember("MANAGER", "SALES_REP")).toBe(false);
  });

  it("offers OWNER only to owners", () => {
    expect(assignableRoles("OWNER")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
    expect(assignableRoles("ADMIN")).toEqual(["ADMIN", "MANAGER", "SALES_REP"]);
  });
});

describe("initials", () => {
  it("takes up to two leading letters", () => {
    expect(initials("ada lovelace byron")).toBe("AL");
    expect(initials("Zed")).toBe("Z");
    expect(initials("   ")).toBe("?");
  });
});
