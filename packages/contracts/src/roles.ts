/** Mirrors the `organization_members.role` check constraint in supabase/migrations. */
export const ROLES = ["OWNER", "ADMIN", "MANAGER", "SALES_REP"] as const;

export type Role = (typeof ROLES)[number];
