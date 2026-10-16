import { describe, expect, it } from "vitest";
import { safeWebUrl } from "./company-row";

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
