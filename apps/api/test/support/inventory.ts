import { rolesWith } from "@atlas/contracts";
import type { Capability } from "@atlas/contracts";
import type { DiscoveredRoute } from "./routes.js";

/** Capabilities enforced in service logic rather than on any route (reviewed, CRM-055). */
export const SERVICE_ENFORCED: { capability: Capability; enforcedBy: string }[] = [
  {
    capability: "members.manage_owners",
    enforcedBy:
      "`private.authorize_member_change` in SQL (only an OWNER grants, revokes or removes ownership; last-owner lock) with `canManageMember` for UI gating; pinned by the DB-mirror tripwire in `authz.test.ts`",
  },
];

/**
 * A single capability, or `a | b` for an any-of list (D-054). Same rendering as the route
 * audit snapshot, so the two never disagree on formatting.
 */
export function describeCapability(capability: unknown): string {
  return Array.isArray(capability) ? capability.join(" | ") : String(capability);
}

function accessOf(route: DiscoveredRoute): string {
  if (route.isPublic) return "public";
  if (!route.hasOrgId) return "auth (no org)";
  return "auth + membership";
}

function rolesOf(route: DiscoveredRoute): string {
  if (!route.hasOrgId || route.capability === undefined) return "—";
  const declared: string[] = Array.isArray(route.capability)
    ? (route.capability as string[])
    : [route.capability as string];
  const roles = new Set<string>();
  for (const capability of declared) {
    for (const role of rolesWith(capability as Capability)) roles.add(role);
  }
  return [...roles].join(", ");
}

/**
 * Renders the generated inventory table for `docs/authorization.md` (CRM-055): one row per
 * discovered route, then the service-enforced capabilities. Pure and deterministic — the drift
 * test regenerates it and diffs against the committed doc.
 */
export function renderInventory(routes: DiscoveredRoute[]): string[] {
  const lines = [
    "| Route | Access | Capability | Roles |",
    "| ----- | ------ | ---------- | ----- |",
  ];
  for (const route of [...routes].sort((a, b) => a.label.localeCompare(b.label))) {
    const capability =
      route.hasOrgId && route.capability !== undefined
        ? `\`${describeCapability(route.capability)}\``
        : "—";
    lines.push(`| \`${route.label}\` | ${accessOf(route)} | ${capability} | ${rolesOf(route)} |`);
  }
  lines.push("", "Capabilities enforced in service logic rather than on a route:", "");
  lines.push("| Capability | Enforced by |", "| ---------- | ----------- |");
  for (const entry of SERVICE_ENFORCED) {
    lines.push(`| \`${entry.capability}\` | ${entry.enforcedBy} |`);
  }
  return lines;
}
