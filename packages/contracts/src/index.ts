export const API_PREFIX = "/api/v1" as const;

export const ROLES = ["OWNER", "ADMIN", "MANAGER", "SALES_REP"] as const;

export type Role = (typeof ROLES)[number];
