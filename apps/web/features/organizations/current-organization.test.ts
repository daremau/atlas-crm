import { describe, expect, it } from "vitest";
import type { Organization } from "@atlas/contracts";
import { resolveCurrentOrganization } from "./current-organization";

const make = (n: number): Organization => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  name: `Org ${String(n)}`,
  slug: `org-${String(n)}`,
  role: "OWNER",
  createdAt: "2026-10-14T12:00:00.000Z",
});
const orgs = [make(1), make(2), make(3)];

describe("resolveCurrentOrganization", () => {
  it("returns the cookie's organization when the caller belongs to it", () => {
    expect(resolveCurrentOrganization(orgs, make(2).id)).toEqual(make(2));
  });

  it("falls back to the first organization without a cookie", () => {
    expect(resolveCurrentOrganization(orgs, undefined)).toEqual(make(1));
  });

  it("ignores a cookie for an organization the caller is not in", () => {
    expect(resolveCurrentOrganization(orgs, make(9).id)).toEqual(make(1));
    expect(resolveCurrentOrganization(orgs, "not-even-a-uuid")).toEqual(make(1));
  });

  it("returns null when the caller has no organizations", () => {
    expect(resolveCurrentOrganization([], make(1).id)).toBeNull();
  });
});
