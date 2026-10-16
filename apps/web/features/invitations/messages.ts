import type { ApiError } from "@/lib/api/errors";

function reference(error: ApiError): string {
  return error.requestId === undefined ? "" : ` (Reference: ${error.requestId})`;
}

/** The state an invitee's page can show once accepting has been attempted or ruled out. */
export type InviteProblem = "expired" | "used" | "not_found" | "mismatch" | "member" | "error";

export interface InviteProblemCopy {
  title: string;
  message: string;
}

/** Plain-language copy per problem. The invited address is never revealed. */
export function inviteProblemCopy(problem: InviteProblem, reference = ""): InviteProblemCopy {
  switch (problem) {
    case "expired":
      return {
        title: "This invitation has expired",
        message:
          "Invitations are valid for 7 days. Ask an owner or admin of the organization to send you a new link.",
      };
    case "used":
      return {
        title: "This invitation has already been used",
        message: "If that was you, you can open Atlas CRM and pick the organization from the menu.",
      };
    case "not_found":
      return {
        title: "We could not find this invitation",
        message:
          "The link may be incomplete, or the invitation was withdrawn. Ask the person who invited you for a new link.",
      };
    case "mismatch":
      return {
        title: "This invitation is for a different account",
        message:
          "This invitation was sent to a different email address. Sign in with that account.",
      };
    case "member":
      return {
        title: "You are already a member",
        message: "You already belong to this organization. You can switch to it from the menu.",
      };
    case "error":
      return {
        title: "We could not accept the invitation",
        message: `Something went wrong. Please try again.${reference}`,
      };
  }
}

/** Maps a failed accept call to the problem state to show. */
export function inviteProblemFor(error: ApiError): InviteProblem {
  switch (error.code) {
    case "INVITATION_EXPIRED":
      return "expired";
    case "INVITATION_ALREADY_USED":
      return "used";
    case "INVITATION_NOT_FOUND":
    case "VALIDATION_FAILED":
      return "not_found";
    case "INVITATION_EMAIL_MISMATCH":
      return "mismatch";
    case "ALREADY_MEMBER":
      return "member";
    default:
      return "error";
  }
}

export interface InvitationFieldErrors {
  email?: string;
  role?: string;
}

export interface InvitationFailure {
  formError?: string;
  fieldErrors?: InvitationFieldErrors;
}

/** Human message for a failed invite, attached to the email field when it is about the address. */
export function createInvitationFailure(error: ApiError): InvitationFailure {
  switch (error.code) {
    case "INVITATION_ALREADY_PENDING":
      return {
        fieldErrors: {
          email:
            "This address already has a pending invitation. Revoke it first if you want to send a new one.",
        },
      };
    case "ALREADY_MEMBER":
      return { fieldErrors: { email: "This person is already a member of the organization." } };
    case "INVITATION_LIMIT_REACHED":
      return {
        formError:
          "There are too many pending invitations. Revoke some you no longer need and try again.",
      };
    case "FORBIDDEN":
      return { formError: `You do not have permission to invite people.${reference(error)}` };
    case "VALIDATION_FAILED": {
      const first = error.errors[0];
      const path = first?.path;
      if (first !== undefined && (path === "email" || path === "role")) {
        return { fieldErrors: { [path]: first.message } };
      }
      return { formError: first?.message ?? "Check the email and role and try again." };
    }
    default:
      return {
        formError: `We could not create the invitation. Please try again.${reference(error)}`,
      };
  }
}

export function revokeInvitationMessage(error: ApiError): string {
  switch (error.code) {
    case "NOT_FOUND":
      return "That invitation is already gone. Reload the page to see the current list.";
    case "INVITATION_ALREADY_USED":
      return "That invitation was just accepted, so it cannot be revoked.";
    case "FORBIDDEN":
      return `You do not have permission to revoke that invitation.${reference(error)}`;
    default:
      return `We could not revoke that invitation. Please try again.${reference(error)}`;
  }
}
