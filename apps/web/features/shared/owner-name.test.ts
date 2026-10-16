import { describe, expect, it } from "vitest";
import { ownerName } from "./owner-name";

describe("ownerName", () => {
  const names = new Map([["u1", "Rae Rep"]]);
  it("resolves owners, unassigned and removed members", () => {
    expect(ownerName("u1", names)).toBe("Rae Rep");
    expect(ownerName(null, names)).toBe("Unassigned");
    expect(ownerName("u2", names)).toBe("Former member");
  });
});
