import type { ZodError } from "zod";
import type { ApiError } from "@/lib/api/errors";

/** " (Reference: <id>)" when the API gave a request id, so support can find the log line. */
export function reference(error: ApiError): string {
  return error.requestId === undefined ? "" : ` (Reference: ${error.requestId})`;
}

/** Per-field messages from API validation errors; only fields the form actually has are kept. */
export function apiFieldErrors<F extends string>(
  error: ApiError,
  isField: (value: unknown) => value is F,
): Partial<Record<F, string>> {
  const fieldErrors: Partial<Record<F, string>> = {};
  for (const issue of error.errors) {
    const field = issue.path.split(".")[0];
    if (isField(field) && fieldErrors[field] === undefined) fieldErrors[field] = issue.message;
  }
  return fieldErrors;
}

/** The same for a failed client-side re-validation inside a Server Action. */
export function zodFieldErrors<F extends string>(
  error: ZodError,
  isField: (value: unknown) => value is F,
): Partial<Record<F, string>> {
  const fieldErrors: Partial<Record<F, string>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (isField(field) && fieldErrors[field] === undefined) fieldErrors[field] = issue.message;
  }
  return fieldErrors;
}
