import { describe, expect, it } from "vitest";
import { CAPABILITIES, ROLES, hasCapability } from "./index.js";
import type { Capability, Role } from "./index.js";

// Full role x capability matrix. CRM-014 extends this table with the domain capabilities.
const MATRIX: Record<Capability, Record<Role, boolean>> = {
  "organization.read": { OWNER: true, ADMIN: true, MANAGER: true, SALES_REP: true },
  "members.read": { OWNER: true, ADMIN: true, MANAGER: true, SALES_REP: true },
  "members.manage": { OWNER: true, ADMIN: true, MANAGER: false, SALES_REP: false },
  "members.manage_owners": { OWNER: true, ADMIN: false, MANAGER: false, SALES_REP: false },
};

describe("hasCapability", () => {
  it("covers every capability in the matrix", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...CAPABILITIES].sort());
  });

  for (const capability of CAPABILITIES) {
    for (const role of ROLES) {
      it(`${role} ${MATRIX[capability][role] ? "has" : "lacks"} ${capability}`, () => {
        expect(hasCapability(role, capability)).toBe(MATRIX[capability][role]);
      });
    }
  }
});
