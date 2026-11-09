/**
 * The ONLY place roles are mapped to capabilities (AGENTS.md section 9). Endpoints and the UI ask
 * `hasCapability` / `can` / the helpers below; nothing else may compare against a role name (the
 * `no-restricted-syntax` lint rule in @atlas/eslint-config enforces it).
 *
 * The database mirrors parts of this map in SQL (defence in depth). A change to the member
 * management capabilities requires reviewing: `authorize_member_change`, `create_invitation`,
 * `revoke_invitation` and the policy `organization_invitations_select_managers`.
 */
import { ROLES } from "./roles.js";
import type { Role } from "./roles.js";

export const CAPABILITIES = [
  "organization.read",
  "organization.manage",
  "members.read",
  "members.manage",
  "members.manage_owners",
  "companies.read",
  "companies.write",
  "contacts.read",
  "contacts.write",
  "imports.read",
  "imports.write",
  "activities.read",
  "activities.write",
  "deals.read.all",
  "deals.write.all",
  "deals.write.own",
  "tasks.read.all",
  "tasks.write.all",
  "tasks.write.own",
  "audit.read",
  "automations.manage",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

const ALL: readonly Capability[] = CAPABILITIES;

const MANAGER_CAPABILITIES: readonly Capability[] = [
  "organization.read",
  "members.read",
  "companies.read",
  "companies.write",
  "contacts.read",
  "contacts.write",
  "imports.read",
  "imports.write",
  "activities.read",
  "activities.write",
  "deals.read.all",
  "deals.write.all",
  "tasks.read.all",
  "tasks.write.all",
  "audit.read",
];

export const ROLE_CAPABILITIES: Record<Role, readonly Capability[]> = {
  OWNER: ALL,
  ADMIN: ALL.filter((capability) => capability !== "members.manage_owners"),
  MANAGER: MANAGER_CAPABILITIES,
  SALES_REP: [
    "organization.read",
    "members.read",
    "companies.read",
    "companies.write",
    "contacts.read",
    "contacts.write",
    "imports.read",
    "imports.write",
    "activities.read",
    "activities.write",
    "deals.read.all",
    "deals.write.own",
    "tasks.read.all",
    "tasks.write.own",
  ],
};

export function capabilitiesFor(role: Role): readonly Capability[] {
  return ROLE_CAPABILITIES[role];
}

export function hasCapability(role: Role, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role].includes(capability);
}

/** For callers that hold a capability list (the web gets it from `GET /organizations/:orgId/me`). */
export function can(capabilities: readonly Capability[], capability: Capability): boolean {
  return capabilities.includes(capability);
}

/** The roles in `ROLES` order that hold `capability`. */
export function rolesWith(capability: Capability): Role[] {
  return ROLES.filter((role) => hasCapability(role, capability));
}

/** Roles a caller may assign: OWNER only with `members.manage_owners`. */
export function assignableRoles(capabilities: readonly Capability[]): Role[] {
  const ownerRoles = rolesWith("members.manage_owners");
  return ROLES.filter(
    (role) => !ownerRoles.includes(role) || can(capabilities, "members.manage_owners"),
  );
}

/** Whether the caller may change or remove a member holding `targetRole`. */
export function canManageMember(capabilities: readonly Capability[], targetRole: Role): boolean {
  if (!can(capabilities, "members.manage")) return false;
  return assignableRoles(capabilities).includes(targetRole);
}

/**
 * The `*.own` / `*.all` check services apply against a loaded record's `owner_id` (from CRM-016):
 * true with the `all` capability, or with the `own` capability when the caller owns the record.
 */
export function canWriteOwned(
  capabilities: readonly Capability[],
  required: { all: Capability; own: Capability },
  ownerId: string | null,
  userId: string,
): boolean {
  if (can(capabilities, required.all)) return true;
  return can(capabilities, required.own) && ownerId !== null && ownerId === userId;
}
