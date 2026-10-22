import type { ApiError } from "@/lib/api/errors";
import { apiFieldErrors, reference } from "@/features/shared/messages";
import { isFormField } from "./schema";
import type { ContactFormField } from "./schema";

export const CONFLICT_MESSAGE =
  "This contact was changed by someone else since you opened it. Your edits weren't saved.";

export const UNARCHIVE_EMAIL_TAKEN =
  "Another active contact already uses this email. Change this contact's email before restoring it.";

export interface ContactActionState {
  ok: boolean;
  formError?: string;
  fieldErrors?: Partial<Record<ContactFormField, string>>;
  /** The record changed since it was loaded (409 VERSION_CONFLICT, D-044). */
  conflict?: boolean;
}

/** Human result for a failed contact call. Never exposes raw API text beyond contract messages. */
export function contactFailure(
  error: ApiError,
  action: "save" | "archive" | "unarchive" | "load",
): ContactActionState {
  switch (error.code) {
    case "CONTACT_EMAIL_TAKEN":
      // Restoring has no email field on screen, so the message goes to the page.
      if (action === "unarchive") return { ok: false, formError: UNARCHIVE_EMAIL_TAKEN };
      return {
        ok: false,
        fieldErrors: { email: "A contact with this email already exists" },
      };
    case "COMPANY_NOT_FOUND":
      return {
        ok: false,
        fieldErrors: { companyId: "That company could not be found. Choose another one." },
      };
    case "OWNER_NOT_MEMBER":
      return {
        ok: false,
        fieldErrors: {
          ownerId: "That person is no longer a member of this organization. Choose another owner.",
        },
      };
    case "VERSION_CONFLICT":
      return {
        ok: false,
        conflict: true,
        formError:
          action === "save"
            ? CONFLICT_MESSAGE
            : `This contact was changed by someone else since you opened it. The page now shows the latest version; try again.`,
      };
    case "FORBIDDEN":
      return { ok: false, formError: "You do not have permission to change contacts." };
    case "NOT_FOUND":
      return { ok: false, formError: "This contact no longer exists. Go back to the list." };
    case "VALIDATION_FAILED": {
      const fieldErrors = apiFieldErrors(error, isFormField);
      if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
      return { ok: false, formError: `Check the details and try again.${reference(error)}` };
    }
    default: {
      const verb = action === "load" ? "load the latest version" : `${action} the contact`;
      return { ok: false, formError: `We could not ${verb}. Please try again.${reference(error)}` };
    }
  }
}
