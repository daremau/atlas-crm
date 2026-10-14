import type { Role } from "@atlas/contracts";

const LABELS: Record<Role, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MANAGER: "Manager",
  SALES_REP: "Sales rep",
};

export function roleLabel(role: Role): string {
  return LABELS[role];
}
