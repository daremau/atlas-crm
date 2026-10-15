import type { ApiError } from "@/lib/api/errors";

function reference(error: ApiError): string {
  return error.requestId === undefined ? "" : ` (Reference: ${error.requestId})`;
}

/** Human message for a failed member change. Never exposes raw API text. */
export function memberActionMessage(error: ApiError, action: "change" | "remove"): string {
  switch (error.code) {
    case "LAST_OWNER":
      return "An organization must keep at least one owner. Make someone else an owner first.";
    case "FORBIDDEN":
      return `You do not have permission to do that.${reference(error)}`;
    case "NOT_FOUND":
      return "That person is no longer a member of this organization. Reload the page to see the current list.";
    case "VALIDATION_FAILED":
      return error.errors[0]?.message ?? "Choose a valid role.";
    default:
      return `We could not ${action === "change" ? "change that role" : "remove that member"}. Please try again.${reference(error)}`;
  }
}
