/**
 * Stable error-code registry. Every Problem Details response carries one of these codes.
 * Add a code only when something uses it.
 */
export const ERROR_CODES = {
  AUTH_REQUIRED: { status: 401, title: "Authentication required" },
  AUTH_INVALID_TOKEN: { status: 401, title: "Invalid access token" },
  AUTH_TOKEN_EXPIRED: { status: 401, title: "Access token expired" },
  VALIDATION_FAILED: { status: 400, title: "Validation failed" },
  MALFORMED_REQUEST: { status: 400, title: "Malformed request" },
  FORBIDDEN: { status: 403, title: "You do not have permission to do that" },
  NOT_FOUND: { status: 404, title: "Resource not found" },
  ALREADY_MEMBER: { status: 409, title: "Already a member" },
  COMPANY_DOMAIN_TAKEN: { status: 409, title: "Another company already uses this domain" },
  CONTACT_EMAIL_TAKEN: { status: 409, title: "Another contact already uses this email address" },
  COMPANY_NOT_FOUND: { status: 422, title: "That company does not exist in this organization" },
  CONTACT_NOT_FOUND: { status: 422, title: "That contact does not exist in this organization" },
  DEAL_NOT_FOUND: { status: 422, title: "That deal does not exist in this organization" },
  PIPELINE_NOT_FOUND: { status: 422, title: "That pipeline does not exist in this organization" },
  STAGE_NOT_IN_PIPELINE: { status: 422, title: "That stage does not belong to the pipeline" },
  OWNER_NOT_MEMBER: { status: 422, title: "The owner must be a member of this organization" },
  ASSIGNEE_NOT_MEMBER: {
    status: 422,
    title: "The assignee must be a member of this organization",
  },
  // Raised by the database at commit if an organization would lack a default pipeline (D-051);
  // create_organization always creates one, so clients should never see it.
  DEFAULT_PIPELINE_REQUIRED: { status: 409, title: "An organization must keep a default pipeline" },
  INVITATION_NOT_FOUND: { status: 404, title: "Invitation not found" },
  INVITATION_EXPIRED: { status: 410, title: "Invitation expired" },
  INVITATION_ALREADY_USED: { status: 409, title: "Invitation already used" },
  INVITATION_EMAIL_MISMATCH: {
    status: 403,
    title: "Invitation is for a different email address",
  },
  INVITATION_ALREADY_PENDING: {
    status: 409,
    title: "An invitation for this email is already pending",
  },
  INVITATION_LIMIT_REACHED: { status: 409, title: "Too many pending invitations" },
  LAST_OWNER: { status: 409, title: "An organization must keep at least one owner" },
  ORGANIZATION_SLUG_TAKEN: { status: 409, title: "Organization slug already taken" },
  DEAL_ARCHIVED: { status: 409, title: "Archived deals cannot be moved" },
  AUTOMATION_EXECUTION_NOT_FOUND: { status: 404, title: "Automation execution not found" },
  TASK_ARCHIVED: { status: 409, title: "Archived tasks cannot be completed or reopened" },
  VERSION_CONFLICT: { status: 409, title: "This record changed since you loaded it" },
  IMPORT_FILE_INVALID: { status: 400, title: "Upload a non-empty CSV file" },
  IMPORT_START_FAILED: { status: 502, title: "The import could not be started" },
  RATE_LIMITED: { status: 429, title: "Too many requests" },
  PAYLOAD_TOO_LARGE: { status: 413, title: "Payload too large" },
  INTERNAL_ERROR: { status: 500, title: "Internal server error" },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export const ERROR_CODE_VALUES = Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]];

const PROBLEM_TYPE_BASE = "https://atlas.local/problems/";

/** `AUTH_INVALID_TOKEN` -> `https://atlas.local/problems/auth-invalid-token`. */
export function problemType(code: ErrorCode): string {
  return `${PROBLEM_TYPE_BASE}${code.toLowerCase().replaceAll("_", "-")}`;
}
