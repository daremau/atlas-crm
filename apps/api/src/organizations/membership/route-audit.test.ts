import "reflect-metadata";
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { DiscoveryService, MetadataScanner, ModulesContainer, Reflector } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CAPABILITIES } from "@atlas/contracts";
import { createTestApp } from "../../../test/support/test-app.js";
import type { TestApp } from "../../../test/support/test-app.js";
import { AuthGuard } from "../../auth/auth.guard.js";
import { IS_PUBLIC_KEY } from "../../auth/public.decorator.js";
import { CapabilityGuard } from "./capability.guard.js";
import { OrganizationMembershipGuard } from "./organization-membership.guard.js";
import { REQUIRED_CAPABILITY_KEY } from "./require-capability.decorator.js";

interface AuditedRoute {
  label: string;
  hasOrgId: boolean;
  guards: unknown[];
  capability: unknown;
  isPublic: boolean;
}

let t: TestApp;
let routes: AuditedRoute[] = [];
let authGuardIsGlobal = false;

const METHOD_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(RequestMethod)
    .filter(([, value]) => typeof value === "number")
    .map(([name, value]) => [value as number, name]),
);

function joinPath(...parts: string[]): string {
  return (
    "/" +
    parts
      .flatMap((part) => part.split("/"))
      .filter((part) => part !== "")
      .join("/")
  );
}

beforeAll(async () => {
  t = await createTestApp();
  const discovery = new DiscoveryService(t.app.get(ModulesContainer));
  const scanner = new MetadataScanner();
  const reflector = t.app.get(Reflector);

  authGuardIsGlobal = discovery
    .getProviders()
    .some(
      (wrapper) =>
        wrapper.instance instanceof AuthGuard && String(wrapper.token).startsWith("APP_GUARD"),
    );

  for (const wrapper of discovery.getControllers()) {
    const instance: unknown = wrapper.instance;
    const metatype: unknown = wrapper.metatype;
    if (instance === null || typeof instance !== "object" || typeof metatype !== "function") {
      continue;
    }
    const controllerPath = String(
      (Reflect.getMetadata(PATH_METADATA, metatype) as string | string[] | undefined) ?? "",
    );
    const classGuards =
      (Reflect.getMetadata(GUARDS_METADATA, metatype) as unknown[] | undefined) ?? [];
    for (const name of scanner.getAllMethodNames(Object.getPrototypeOf(instance) as object)) {
      const handler = (instance as Record<string, unknown>)[name];
      if (typeof handler !== "function") continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
      if (method === undefined) continue;
      const path = joinPath(
        controllerPath,
        String(Reflect.getMetadata(PATH_METADATA, handler) ?? ""),
      );
      const handlerGuards =
        (Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ?? [];
      routes.push({
        label: `${METHOD_NAMES[method] ?? String(method)} ${path}`,
        hasOrgId: path.split("/").includes(":orgId"),
        guards: [...classGuards, ...handlerGuards],
        capability: Reflect.getMetadata(REQUIRED_CAPABILITY_KEY, handler),
        isPublic:
          reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [handler, metatype]) ===
          true,
      });
    }
  }
  routes = routes.sort((a, b) => a.label.localeCompare(b.label));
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
        "GET /health/live :: public",
        "GET /me :: auth",
        "GET /organizations :: auth",
        "GET /organizations/:orgId :: auth + membership + organization.read",
        "GET /organizations/:orgId/invitations :: auth + membership + members.manage",
        "GET /organizations/:orgId/me :: auth + membership + organization.read",
        "GET /organizations/:orgId/members :: auth + membership + members.read",
        "PATCH /organizations/:orgId/members/:userId :: auth + membership + members.manage",
        "POST /invitations/accept :: auth",
        "POST /invitations/preview :: auth",
        "POST /organizations :: auth",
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
