import type { ApiError } from "@/lib/api/errors";
import { apiFieldErrors, reference } from "@/features/shared/messages";
import { isFormField } from "./schema";
import type { CompanyFormField } from "./schema";

export const CONFLICT_MESSAGE =
  "This company was changed by someone else since you opened it. Your edits weren't saved.";

export interface CompanyActionState {
  ok: boolean;
  formError?: string;
  fieldErrors?: Partial<Record<CompanyFormField, string>>;
  /** The record changed since it was loaded (409 VERSION_CONFLICT, D-044). */
  conflict?: boolean;
}

/** Human result for a failed company call. Never exposes raw API text beyond contract messages. */
export function companyFailure(
  error: ApiError,
  action: "save" | "archive" | "unarchive" | "load",
): CompanyActionState {
  switch (error.code) {
    case "COMPANY_DOMAIN_TAKEN":
      return {
        ok: false,
        fieldErrors: { domain: "Another company already uses this domain." },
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
            : `This company was changed by someone else since you opened it. The page now shows the latest version; try again.`,
      };
    case "FORBIDDEN":
      return { ok: false, formError: "You do not have permission to change companies." };
    case "NOT_FOUND":
      return { ok: false, formError: "This company no longer exists. Go back to the list." };
    case "VALIDATION_FAILED": {
      const fieldErrors = apiFieldErrors(error, isFormField);
      if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
      return { ok: false, formError: `Check the details and try again.${reference(error)}` };
    }
    default: {
      const verb = action === "load" ? "load the latest version" : `${action} the company`;
      return { ok: false, formError: `We could not ${verb}. Please try again.${reference(error)}` };
    }
  }
}
