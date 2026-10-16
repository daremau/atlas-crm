import { describe, expect, it } from "vitest";
import { ownerName, safeWebUrl } from "./company-row";

describe("ownerName", () => {
  const names = new Map([["u1", "Rae Rep"]]);
  it("resolves owners, unassigned and removed members", () => {
    expect(ownerName("u1", names)).toBe("Rae Rep");
    expect(ownerName(null, names)).toBe("Unassigned");
    expect(ownerName("u2", names)).toBe("Former member");
  });
});

describe("safeWebUrl", () => {
  it("links only http(s) addresses", () => {
    expect(safeWebUrl("https://acme.com/about")).toBe("https://acme.com/about");
    expect(safeWebUrl("http://acme.com")).toBe("http://acme.com/");
    expect(safeWebUrl("javascript:alert(1)")).toBeNull();
    expect(safeWebUrl("data:text/html,x")).toBeNull();
    expect(safeWebUrl("acme.com")).toBeNull();
    expect(safeWebUrl(null)).toBeNull();
  });
});
