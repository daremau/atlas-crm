import { ROLES, hasCapability } from "@atlas/contracts";
import type { Role } from "@atlas/contracts";

/**
 * UX-only mirror of the server rules: the controls offered to the caller. The API and the
 * database enforce the real rules, so a wrong guess here can only show a control that fails.
 */

/** Whether the caller gets any management controls at all. */
export function canManageMembers(callerRole: Role): boolean {
  return hasCapability(callerRole, "members.manage");
}

/** Whether the caller may change or remove this member (owners only for owners). */
export function canManageMember(callerRole: Role, memberRole: Role): boolean {
  if (!canManageMembers(callerRole)) return false;
  return memberRole !== "OWNER" || hasCapability(callerRole, "members.manage_owners");
}

/** Roles the caller may assign; OWNER only when they may manage owners. */
export function assignableRoles(callerRole: Role): readonly Role[] {
  return ROLES.filter(
    (role) => role !== "OWNER" || hasCapability(callerRole, "members.manage_owners"),
  );
}

export function initials(displayName: string): string {
  const letters = displayName
    .split(/\s+/)
    .filter((part) => part !== "")
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? "");
  return letters.join("").toUpperCase() || "?";
}
