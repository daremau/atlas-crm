/**
 * The ONLY place roles are mapped to capabilities (AGENTS.md section 9). Endpoints and the UI ask
 * `hasCapability(role, capability)`; nothing else may compare against a role name.
 *
 * The database RPCs `change_member_role` and `remove_member` re-check these rules in SQL
 * (defence in depth) and mirror this map: keep the two in sync. CRM-014 adds the domain
 * capabilities (companies, deals, ...) and the endpoint x role matrix test.
 */
import type { Role } from "./roles.js";

export const CAPABILITIES = [
  "organization.read",
  "members.read",
  "members.manage",
  "members.manage_owners",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

export const ROLE_CAPABILITIES: Record<Role, readonly Capability[]> = {
  OWNER: ["organization.read", "members.read", "members.manage", "members.manage_owners"],
  ADMIN: ["organization.read", "members.read", "members.manage"],
  MANAGER: ["organization.read", "members.read"],
  SALES_REP: ["organization.read", "members.read"],
};

export function hasCapability(role: Role, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role].includes(capability);
}
