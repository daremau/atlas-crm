import { describe, expect, it } from "vitest";
import {
  CAPABILITIES,
  ROLES,
  assignableRoles,
  can,
  canManageMember,
  canWriteOwned,
  capabilitiesFor,
  hasCapability,
  rolesWith,
} from "./index.js";
import type { Capability, Role } from "./index.js";

const ALL4: Role[] = ["OWNER", "ADMIN", "MANAGER", "SALES_REP"];

// Explicit expected role x capability table. Any change to the map is a deliberate test change.
const ALLOWED: Record<Capability, Role[]> = {
  "organization.read": ALL4,
  "organization.manage": ["OWNER", "ADMIN"],
  "members.read": ALL4,
  "members.manage": ["OWNER", "ADMIN"],
  "members.manage_owners": ["OWNER"],
  "companies.read": ALL4,
  "companies.write": ALL4,
  "contacts.read": ALL4,
  "contacts.write": ALL4,
  "imports.read": ALL4,
  "imports.write": ALL4,
  "activities.read": ALL4,
  "activities.write": ALL4,
  "deals.read.all": ALL4,
  "deals.write.all": ["OWNER", "ADMIN", "MANAGER"],
  "deals.write.own": ["OWNER", "ADMIN", "SALES_REP"],
  "tasks.read.all": ALL4,
  "tasks.write.all": ["OWNER", "ADMIN", "MANAGER"],
  "tasks.write.own": ["OWNER", "ADMIN", "SALES_REP"],
  "audit.read": ["OWNER", "ADMIN", "MANAGER"],
  "automations.manage": ["OWNER", "ADMIN"],
};

describe("hasCapability (full matrix)", () => {
  it("covers every capability in the table", () => {
    expect(Object.keys(ALLOWED).sort()).toEqual([...CAPABILITIES].sort());
  });

  for (const capability of CAPABILITIES) {
    for (const role of ROLES) {
      const expected = ALLOWED[capability].includes(role);
      it(`${role} ${expected ? "has" : "lacks"} ${capability}`, () => {
        expect(hasCapability(role, capability)).toBe(expected);
      });
    }
  }

  it("capabilitiesFor returns exactly the table for each role", () => {
    for (const role of ROLES) {
      const expected = CAPABILITIES.filter((c) => ALLOWED[c].includes(role));
      expect([...capabilitiesFor(role)].sort()).toEqual([...expected].sort());
    }
  });
});

describe("helpers", () => {
  it("can checks a capability list", () => {
    expect(can(capabilitiesFor("MANAGER"), "audit.read")).toBe(true);
    expect(can(capabilitiesFor("SALES_REP"), "audit.read")).toBe(false);
    expect(can([], "organization.read")).toBe(false);
  });

  it("rolesWith lists roles in ROLES order", () => {
    expect(rolesWith("deals.write.own")).toEqual(["OWNER", "ADMIN", "SALES_REP"]);
  });

  it("assignableRoles includes OWNER only with members.manage_owners", () => {
    expect(assignableRoles(capabilitiesFor("OWNER"))).toEqual([
      "OWNER",
      "ADMIN",
      "MANAGER",
      "SALES_REP",
    ]);
    expect(assignableRoles(capabilitiesFor("ADMIN"))).toEqual(["ADMIN", "MANAGER", "SALES_REP"]);
    expect(assignableRoles([])).toEqual(["ADMIN", "MANAGER", "SALES_REP"]);
  });

  it("canManageMember needs members.manage and, for owners, members.manage_owners", () => {
    expect(canManageMember(capabilitiesFor("OWNER"), "OWNER")).toBe(true);
    expect(canManageMember(capabilitiesFor("ADMIN"), "OWNER")).toBe(false);
    expect(canManageMember(capabilitiesFor("ADMIN"), "SALES_REP")).toBe(true);
    expect(canManageMember(capabilitiesFor("MANAGER"), "SALES_REP")).toBe(false);
    expect(canManageMember(["members.manage_owners"], "OWNER")).toBe(false);
  });

  describe("canWriteOwned", () => {
    const required = { all: "deals.write.all", own: "deals.write.own" } as const;
    it("allows with the all capability regardless of owner", () => {
      expect(canWriteOwned(capabilitiesFor("MANAGER"), required, "u2", "u1")).toBe(true);
      expect(canWriteOwned(capabilitiesFor("MANAGER"), required, null, "u1")).toBe(true);
    });
    it("allows with the own capability only for the owner", () => {
      expect(canWriteOwned(capabilitiesFor("SALES_REP"), required, "u1", "u1")).toBe(true);
      expect(canWriteOwned(capabilitiesFor("SALES_REP"), required, "u2", "u1")).toBe(false);
      expect(canWriteOwned(capabilitiesFor("SALES_REP"), required, null, "u1")).toBe(false);
    });
    it("denies with neither", () => {
      expect(canWriteOwned([], required, "u1", "u1")).toBe(false);
    });
  });
});

describe("DB mirror tripwire", () => {
  // These lists are hard-coded in SQL. If this fails, review and update (with a new migration):
  // authorize_member_change, create_invitation, revoke_invitation and the policy
  // organization_invitations_select_managers.
  //
  // CRM-016: the companies INSERT/UPDATE policies use plain membership (`private.is_org_member`)
  // because every role holds companies.write. If that stops being true, switch them to
  // `private.has_org_role(...)` in a new migration; the second test below is the tripwire.
  it("member management roles match the SQL functions and policies", () => {
    expect(rolesWith("members.manage")).toEqual(["OWNER", "ADMIN"]);
    expect(rolesWith("members.manage_owners")).toEqual(["OWNER"]);
  });

  // CRM-048 (D-089): every automation_rules policy hard-codes array['OWNER', 'ADMIN'].
  it("only OWNER and ADMIN manage automation rules, as the RLS policies assume", () => {
    expect(rolesWith("automations.manage")).toEqual(["OWNER", "ADMIN"]);
  });

  it("every role may read and write companies, as the companies RLS policies assume", () => {
    expect(rolesWith("companies.read")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
    expect(rolesWith("companies.write")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
  });

  it("every role may read and write contacts, as the contacts RLS policies assume", () => {
    expect(rolesWith("contacts.read")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
    expect(rolesWith("contacts.write")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
  });

  // CRM-026 (D-062): the activities SELECT/INSERT policies use plain membership
  // (`activities_select_member`, `activities_insert_member`). If activities.write is ever
  // restricted, ship a migration switching the insert policy to private.has_org_role.
  it("every role may read and write activities, as the activities RLS policies assume", () => {
    expect(rolesWith("activities.read")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
    expect(rolesWith("activities.write")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
  });

  // CRM-021 (D-054): the deals INSERT/UPDATE policies hard-code the write-all roles as
  // array['OWNER', 'ADMIN', 'MANAGER'] in `deals_insert_own_or_all` and `deals_update_own_or_all`
  // (using + with check). Anyone else may write only deals they own. If either list below changes,
  // ship a new migration that replaces both policies, then update this test.
  it("deals.write.all matches the roles hard-coded in the deals RLS policies", () => {
    expect(rolesWith("deals.write.all")).toEqual(["OWNER", "ADMIN", "MANAGER"]);
    expect(rolesWith("deals.write.own")).toEqual(["OWNER", "ADMIN", "SALES_REP"]);
    expect(rolesWith("deals.read.all")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
  });

  // CRM-028 (D-069): the tasks INSERT/UPDATE policies (`tasks_insert_own_or_all`,
  // `tasks_update_own_or_all`) and `private.lock_task_for_status_change` (used by complete_task and
  // reopen_task) hard-code the write-all roles as array['OWNER', 'ADMIN', 'MANAGER']; anyone else
  // may write only tasks assigned to them. If these lists change, ship a migration replacing them.
  it("tasks.write.all matches the roles hard-coded in the tasks RLS policies and RPCs", () => {
    expect(rolesWith("tasks.write.all")).toEqual(["OWNER", "ADMIN", "MANAGER"]);
    expect(rolesWith("tasks.write.own")).toEqual(["OWNER", "ADMIN", "SALES_REP"]);
    expect(rolesWith("tasks.read.all")).toEqual(["OWNER", "ADMIN", "MANAGER", "SALES_REP"]);
  });

  // CRM-024 (D-004): the audit_events SELECT policy `audit_events_select_audit_readers` hard-codes
  // array['OWNER', 'ADMIN', 'MANAGER']. IF THE CAPABILITY MAP CHANGES who holds audit.read, ship a
  // new migration that replaces that policy, then update this test.
  it("audit.read matches the roles hard-coded in the audit_events RLS policy", () => {
    expect(rolesWith("audit.read")).toEqual(["OWNER", "ADMIN", "MANAGER"]);
  });
});
