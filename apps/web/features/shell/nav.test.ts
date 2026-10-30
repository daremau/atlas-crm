import { describe, expect, it } from "vitest";
import { NAV_ITEMS, isNavActive } from "./nav";

function item(label: string) {
  const found = NAV_ITEMS.find((candidate) => candidate.label === label);
  if (found === undefined) throw new Error(`no nav item ${label}`);
  return found;
}

describe("isNavActive", () => {
  it("matches the section root and anything below it", () => {
    expect(isNavActive("/app/companies", item("Companies"))).toBe(true);
    expect(isNavActive("/app/companies/new", item("Companies"))).toBe(true);
    expect(isNavActive("/app/companies/0b2f", item("Companies"))).toBe(true);
  });

  it("does not match look-alike prefixes or other sections", () => {
    expect(isNavActive("/app/companies-archive", item("Companies"))).toBe(false);
    expect(isNavActive("/app", item("Companies"))).toBe(false);
    expect(isNavActive("/app/settings/members", item("Companies"))).toBe(false);
  });

  it("marks Settings active for every settings page", () => {
    expect(isNavActive("/app/settings/members", item("Settings"))).toBe(true);
    expect(isNavActive("/app/settings", item("Settings"))).toBe(true);
    expect(isNavActive("/app/companies", item("Settings"))).toBe(false);
  });

  it("marks Contacts active for its pages only", () => {
    expect(isNavActive("/app/contacts", item("Contacts"))).toBe(true);
    expect(isNavActive("/app/contacts/new", item("Contacts"))).toBe(true);
    expect(isNavActive("/app/contacts-archive", item("Contacts"))).toBe(false);
    expect(isNavActive("/app/companies", item("Contacts"))).toBe(false);
    expect(isNavActive("/app/contacts", item("Companies"))).toBe(false);
  });

  it("marks Deals active for its pages only", () => {
    expect(isNavActive("/app/deals", item("Deals"))).toBe(true);
    expect(isNavActive("/app/deals/new", item("Deals"))).toBe(true);
    expect(isNavActive("/app/deals/0b2f", item("Deals"))).toBe(true);
    expect(isNavActive("/app/deals-archive", item("Deals"))).toBe(false);
    expect(isNavActive("/app/contacts", item("Deals"))).toBe(false);
  });

  it("marks Tasks active for its pages only", () => {
    expect(isNavActive("/app/tasks", item("Tasks"))).toBe(true);
    expect(isNavActive("/app/tasks/new", item("Tasks"))).toBe(true);
    expect(isNavActive("/app/tasks/0b2f", item("Tasks"))).toBe(true);
    expect(isNavActive("/app/tasks-archive", item("Tasks"))).toBe(false);
    expect(isNavActive("/app/deals", item("Tasks"))).toBe(false);
  });

  it("marks Dashboard active on /app only, never below it", () => {
    expect(isNavActive("/app", item("Dashboard"))).toBe(true);
    expect(isNavActive("/app/companies", item("Dashboard"))).toBe(false);
    expect(isNavActive("/app/deals/board", item("Dashboard"))).toBe(false);
    expect(isNavActive("/app", item("Companies"))).toBe(false);
  });

  it("marks Audit log active for its page only", () => {
    expect(isNavActive("/app/audit", item("Audit log"))).toBe(true);
    expect(isNavActive("/app/audit-archive", item("Audit log"))).toBe(false);
    expect(isNavActive("/app", item("Audit log"))).toBe(false);
    expect(isNavActive("/app/deals", item("Audit log"))).toBe(false);
  });
});
