import type { ApiError } from "@/lib/api/errors";
import { apiFieldErrors, reference } from "@/features/shared/messages";
import { isFormField } from "./schema";
import type { DealFormField } from "./schema";

export const CONFLICT_MESSAGE =
  "This deal was changed by someone else since you opened it. Your edits weren't saved.";

export interface DealActionState {
  ok: boolean;
  formError?: string;
  fieldErrors?: Partial<Record<DealFormField, string>>;
  /** The record changed since it was loaded (409 VERSION_CONFLICT, D-044). */
  conflict?: boolean;
}

/** Human result for a failed deal call. Never exposes raw API text beyond contract messages. */
export function dealFailure(
  error: ApiError,
  action: "save" | "archive" | "unarchive" | "load",
): DealActionState {
  switch (error.code) {
    case "COMPANY_NOT_FOUND":
      return {
        ok: false,
        fieldErrors: { companyId: "That company could not be found. Choose another one." },
      };
    case "CONTACT_NOT_FOUND":
      return {
        ok: false,
        fieldErrors: {
          primaryContactId: "That contact could not be found. Choose another one.",
        },
      };
    case "PIPELINE_NOT_FOUND":
      return {
        ok: false,
        fieldErrors: { pipelineId: "That pipeline could not be found. Choose another one." },
      };
    case "STAGE_NOT_IN_PIPELINE":
      return {
        ok: false,
        fieldErrors: {
          stageId: "That stage is not part of the chosen pipeline. Choose another one.",
        },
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
            : `This deal was changed by someone else since you opened it. The page now shows the latest version; try again.`,
      };
    case "FORBIDDEN":
      return {
        ok: false,
        formError:
          action === "load"
            ? "You do not have permission to see this deal."
            : "You do not have permission to change this deal. Only its owner or a manager can.",
      };
    case "NOT_FOUND":
      return { ok: false, formError: "This deal no longer exists. Go back to the list." };
    case "VALIDATION_FAILED": {
      const fieldErrors = apiFieldErrors(error, isFormField);
      if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
      return { ok: false, formError: `Check the details and try again.${reference(error)}` };
    }
    default: {
      const verb = action === "load" ? "load the latest version" : `${action} the deal`;
      return { ok: false, formError: `We could not ${verb}. Please try again.${reference(error)}` };
    }
  }
}

/** Why a board move failed, and whether the board must be re-read to show the truth. */
export interface MoveFailure {
  message: string;
  /** The deal changed or vanished behind the board: refresh so it shows what is current. */
  refresh: boolean;
  /** A version conflict (409): the deal changed since it was loaded. */
  conflict?: boolean;
}

/** Human result for a failed stage move (CRM-023). Never exposes raw API text. */
export function moveFailure(error: ApiError): MoveFailure {
  switch (error.code) {
    case "VERSION_CONFLICT":
      return {
        message:
          "This deal was changed by someone else. The board now shows the latest version; try again.",
        refresh: true,
        conflict: true,
      };
    case "DEAL_ARCHIVED":
      return { message: "This deal was archived, so it can't be moved.", refresh: true };
    case "FORBIDDEN":
      return { message: "You can only move deals you own.", refresh: false };
    case "NOT_FOUND":
      return { message: "This deal no longer exists.", refresh: true };
    case "STAGE_NOT_IN_PIPELINE":
      return {
        message: "That stage is not part of this deal's pipeline. The board was refreshed.",
        refresh: true,
      };
    default:
      return {
        message: `We could not move the deal. Please try again.${reference(error)}`,
        refresh: false,
      };
  }
}
