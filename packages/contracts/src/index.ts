export const API_PREFIX = "/api/v1" as const;

export const ROLES = ["OWNER", "ADMIN", "MANAGER", "SALES_REP"] as const;

export type Role = (typeof ROLES)[number];

export { ERROR_CODES, ERROR_CODE_VALUES, problemType } from "./errors.js";
export type { ErrorCode } from "./errors.js";
export { problemDetailsSchema } from "./problem-details.js";
export type { ProblemDetails } from "./problem-details.js";
export { meResponseSchema } from "./me.js";
export type { MeResponse } from "./me.js";
