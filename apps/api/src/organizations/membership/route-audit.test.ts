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
            route.hasOrgId ? ` + membership + ${String(route.capability)}` : ""
          }`,
      ),
    ).toMatchInlineSnapshot(`
      [
        "DELETE /organizations/:orgId/invitations/:invitationId :: auth + membership + members.manage",
        "DELETE /organizations/:orgId/members/:userId :: auth + membership + members.manage",
        "GET /docs :: public",
        "GET /health/live :: public",
        "GET /me :: auth",
        "GET /organizations :: auth",
        "GET /organizations/:orgId :: auth + membership + organization.read",
        "GET /organizations/:orgId/companies :: auth + membership + companies.read",
        "GET /organizations/:orgId/companies/:companyId :: auth + membership + companies.read",
        "GET /organizations/:orgId/contacts :: auth + membership + contacts.read",
        "GET /organizations/:orgId/contacts/:contactId :: auth + membership + contacts.read",
        "GET /organizations/:orgId/invitations :: auth + membership + members.manage",
        "GET /organizations/:orgId/me :: auth + membership + organization.read",
        "GET /organizations/:orgId/members :: auth + membership + members.read",
        "GET /organizations/:orgId/pipelines :: auth + membership + organization.read",
        "GET /organizations/:orgId/pipelines/:pipelineId :: auth + membership + organization.read",
        "PATCH /organizations/:orgId/companies/:companyId :: auth + membership + companies.write",
        "PATCH /organizations/:orgId/contacts/:contactId :: auth + membership + contacts.write",
        "PATCH /organizations/:orgId/members/:userId :: auth + membership + members.manage",
        "POST /invitations/accept :: auth",
        "POST /invitations/preview :: auth",
        "POST /organizations :: auth",
        "POST /organizations/:orgId/companies :: auth + membership + companies.write",
        "POST /organizations/:orgId/companies/:companyId/archive :: auth + membership + companies.write",
        "POST /organizations/:orgId/companies/:companyId/unarchive :: auth + membership + companies.write",
        "POST /organizations/:orgId/contacts :: auth + membership + contacts.write",
        "POST /organizations/:orgId/contacts/:contactId/archive :: auth + membership + contacts.write",
        "POST /organizations/:orgId/contacts/:contactId/unarchive :: auth + membership + contacts.write",
        "POST /organizations/:orgId/invitations :: auth + membership + members.manage",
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
      expect(CAPABILITIES as readonly unknown[], `${route.label} capability`).toContain(
        route.capability,
      );
      expect(route.isPublic, `${route.label} must not be public`).toBe(false);
    }
  });

  it("no route without :orgId declares @RequireCapability", () => {
    for (const route of routes.filter((r) => !r.hasOrgId)) {
      expect(route.capability, `${route.label} capability`).toBeUndefined();
    }
  });
});
