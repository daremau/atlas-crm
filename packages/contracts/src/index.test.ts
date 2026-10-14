import { describe, expect, it } from "vitest";
import { ROLES } from "./index.js";

describe("ROLES", () => {
  it("contains the four roles", () => {
    expect([...ROLES]).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
  });
});
