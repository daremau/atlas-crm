import type { ApiError } from "@/lib/api/errors";
import { apiFieldErrors, reference } from "@/features/shared/messages";
import { FUTURE_TIME_MESSAGE, isFormField } from "./schema";
import type { ActivityFormField } from "./schema";

export interface ActivityActionState {
  ok: boolean;
  formError?: string;
  fieldErrors?: Partial<Record<ActivityFormField, string>>;
}

/** The API's future-time wording is for API clients; the form says it its own way. */
function friendly(message: string): string {
  return message.startsWith("An activity records something that already happened")
    ? FUTURE_TIME_MESSAGE
    : message;
}

/** Human result for a failed activity call. Never exposes raw API text beyond contract messages. */
export function activityFailure(error: ApiError): ActivityActionState {
  switch (error.code) {
    case "DEAL_NOT_FOUND":
      return { ok: false, formError: "That deal no longer exists. Reload the page." };
    case "COMPANY_NOT_FOUND":
      return { ok: false, formError: "That company no longer exists. Reload the page." };
    case "CONTACT_NOT_FOUND":
      return { ok: false, formError: "That contact no longer exists. Reload the page." };
    case "FORBIDDEN":
      return { ok: false, formError: "You do not have permission to log activity." };
    case "VALIDATION_FAILED": {
      const raw = apiFieldErrors(error, isFormField);
      const fieldErrors: Partial<Record<ActivityFormField, string>> = {};
      for (const [field, message] of Object.entries(raw)) {
        if (isFormField(field)) fieldErrors[field] = friendly(message);
      }
      if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
      return { ok: false, formError: `Check the details and try again.${reference(error)}` };
    }
    default:
      return {
        ok: false,
        formError: `We could not save this activity. Please try again.${reference(error)}`,
      };
  }
}
