import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DiscoveryService, ModulesContainer } from "@nestjs/core";
import { CAPABILITIES } from "@atlas/contracts";
import { createTestApp } from "../../../test/support/test-app.js";
import type { TestApp } from "../../../test/support/test-app.js";
import { discoverRoutes } from "../../../test/support/routes.js";
import type { DiscoveredRoute } from "../../../test/support/routes.js";
import { AuthGuard } from "../../auth/auth.guard.js";
import { CapabilityGuard } from "./capability.guard.js";
import { OrganizationMembershipGuard } from "./organization-membership.guard.js";

/** A single capability, or `a | b` for an any-of list (D-054). */
function describeCapability(capability: unknown): string {
  return Array.isArray(capability) ? capability.join(" | ") : String(capability);
}

let t: TestApp;
let routes: DiscoveredRoute[] = [];
let authGuardIsGlobal = false;

beforeAll(async () => {
  t = await createTestApp();
  const discovery = new DiscoveryService(t.app.get(ModulesContainer));
  authGuardIsGlobal = discovery
    .getProviders()
    .some(
      (wrapper) =>
        wrapper.instance instanceof AuthGuard && String(wrapper.token).startsWith("APP_GUARD"),
    );
  routes = discoverRoutes(t.app);
});

afterAll(async () => {
  await t.app.close();
});

describe("route audit (every controller route, AGENTS.md section 9)", () => {
  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(8);
  });

  it("runs AuthGuard globally, so every non-@Public route needs a valid JWT", () => {
    expect(authGuardIsGlobal).toBe(true);
  });

  it("lists the audited routes", () => {
    // Printed on failure and reviewable in the snapshot: adding a route means classifying it.
    expect(
      routes.map(
        (route) =>
          `${route.label} :: ${route.isPublic ? "public" : "auth"}${
            route.hasOrgId ? ` + membership + ${describeCapability(route.capability)}` : ""
          }`,
      ),
    ).toMatchInlineSnapshot(`
      [
        "DELETE /organizations/:orgId/automations/:ruleId :: auth + membership + automations.manage",
        "DELETE /organizations/:orgId/invitations/:invitationId :: auth + membership + members.manage",
        "DELETE /organizations/:orgId/members/:userId :: auth + membership + members.manage",
        "GET /docs :: public",
        "GET /health/live :: public",
        "GET /health/ready :: public",
        "GET /me :: auth",
        "GET /organizations :: auth",
        "GET /organizations/:orgId :: auth + membership + organization.read",
        "GET /organizations/:orgId/activities :: auth + membership + activities.read",
        "GET /organizations/:orgId/audit-events :: auth + membership + audit.read",
        "GET /organizations/:orgId/automations :: auth + membership + automations.manage",
        "GET /organizations/:orgId/automations/:ruleId :: auth + membership + automations.manage",
        "GET /organizations/:orgId/companies :: auth + membership + companies.read",
        "GET /organizations/:orgId/companies/:companyId :: auth + membership + companies.read",
        "GET /organizations/:orgId/contacts :: auth + membership + contacts.read",
        "GET /organizations/:orgId/contacts/:contactId :: auth + membership + contacts.read",
        "GET /organizations/:orgId/dashboard :: auth + membership + organization.read",
        "GET /organizations/:orgId/deals :: auth + membership + deals.read.all",
        "GET /organizations/:orgId/deals/:dealId :: auth + membership + deals.read.all",
        "GET /organizations/:orgId/imports :: auth + membership + imports.read",
        "GET /organizations/:orgId/imports/:importId :: auth + membership + imports.read",
        "GET /organizations/:orgId/imports/:importId/reject-report :: auth + membership + imports.read",
        "GET /organizations/:orgId/invitations :: auth + membership + members.manage",
        "GET /organizations/:orgId/me :: auth + membership + organization.read",
        "GET /organizations/:orgId/members :: auth + membership + members.read",
        "GET /organizations/:orgId/pipelines :: auth + membership + organization.read",
        "GET /organizations/:orgId/pipelines/:pipelineId :: auth + membership + organization.read",
        "GET /organizations/:orgId/search :: auth + membership + organization.read",
        "GET /organizations/:orgId/tasks :: auth + membership + tasks.read.all",
        "GET /organizations/:orgId/tasks/:taskId :: auth + membership + tasks.read.all",
        "PATCH /organizations/:orgId/automations/:ruleId :: auth + membership + automations.manage",
        "PATCH /organizations/:orgId/companies/:companyId :: auth + membership + companies.write",
        "PATCH /organizations/:orgId/contacts/:contactId :: auth + membership + contacts.write",
        "PATCH /organizations/:orgId/deals/:dealId :: auth + membership + deals.write.all | deals.write.own",
        "PATCH /organizations/:orgId/members/:userId :: auth + membership + members.manage",
        "PATCH /organizations/:orgId/tasks/:taskId :: auth + membership + tasks.write.all | tasks.write.own",
        "POST /invitations/accept :: auth",
        "POST /invitations/preview :: auth",
        "POST /organizations :: auth",
        "POST /organizations/:orgId/activities :: auth + membership + activities.write",
        "POST /organizations/:orgId/automations :: auth + membership + automations.manage",
        "POST /organizations/:orgId/automations/:ruleId/disable :: auth + membership + automations.manage",
        "POST /organizations/:orgId/automations/:ruleId/enable :: auth + membership + automations.manage",
        "POST /organizations/:orgId/companies :: auth + membership + companies.write",
        "POST /organizations/:orgId/companies/:companyId/archive :: auth + membership + companies.write",
        "POST /organizations/:orgId/companies/:companyId/unarchive :: auth + membership + companies.write",
        "POST /organizations/:orgId/contacts :: auth + membership + contacts.write",
        "POST /organizations/:orgId/contacts/:contactId/archive :: auth + membership + contacts.write",
        "POST /organizations/:orgId/contacts/:contactId/unarchive :: auth + membership + contacts.write",
        "POST /organizations/:orgId/deals :: auth + membership + deals.write.all | deals.write.own",
        "POST /organizations/:orgId/deals/:dealId/archive :: auth + membership + deals.write.all | deals.write.own",
        "POST /organizations/:orgId/deals/:dealId/move :: auth + membership + deals.write.all | deals.write.own",
        "POST /organizations/:orgId/deals/:dealId/unarchive :: auth + membership + deals.write.all | deals.write.own",
        "POST /organizations/:orgId/imports :: auth + membership + imports.write",
        "POST /organizations/:orgId/invitations :: auth + membership + members.manage",
        "POST /organizations/:orgId/tasks :: auth + membership + tasks.write.all | tasks.write.own",
        "POST /organizations/:orgId/tasks/:taskId/archive :: auth + membership + tasks.write.all | tasks.write.own",
        "POST /organizations/:orgId/tasks/:taskId/complete :: auth + membership + tasks.write.all | tasks.write.own",
        "POST /organizations/:orgId/tasks/:taskId/reopen :: auth + membership + tasks.write.all | tasks.write.own",
        "POST /organizations/:orgId/tasks/:taskId/unarchive :: auth + membership + tasks.write.all | tasks.write.own",
      ]
    `);
  });

  it("every :orgId route has both guards and a known @RequireCapability", () => {
    const orgRoutes = routes.filter((route) => route.hasOrgId);
    expect(orgRoutes.length).toBeGreaterThan(0);
    for (const route of orgRoutes) {
      expect(route.guards, `${route.label} guards`).toEqual(
        expect.arrayContaining([OrganizationMembershipGuard, CapabilityGuard]),
      );
      // A single capability or a non-empty any-of list; every entry must be a known capability.
      const declared: unknown[] = Array.isArray(route.capability)
        ? (route.capability as unknown[])
        : [route.capability];
      expect(declared.length, `${route.label} capability list`).toBeGreaterThan(0);
      for (const capability of declared) {
        expect(CAPABILITIES as readonly unknown[], `${route.label} capability`).toContain(
          capability,
        );
      }
      expect(route.isPublic, `${route.label} must not be public`).toBe(false);
    }
  });

  it("no route without :orgId declares @RequireCapability", () => {
    for (const route of routes.filter((r) => !r.hasOrgId)) {
      expect(route.capability, `${route.label} capability`).toBeUndefined();
    }
  });
});
