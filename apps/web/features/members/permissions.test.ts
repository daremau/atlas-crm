import { describe, expect, it } from "vitest";
import { initials } from "./permissions";

describe("initials", () => {
  it("takes up to two leading letters", () => {
    expect(initials("ada lovelace byron")).toBe("AL");
    expect(initials("Zed")).toBe("Z");
    expect(initials("   ")).toBe("?");
  });
});
