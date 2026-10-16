"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createInvitationRequestSchema, invitationTokenRequestSchema } from "@atlas/contracts";
import type { CreateInvitationRequest } from "@atlas/contracts";
import { ApiError } from "@/lib/api/errors";
import { rememberOrganization } from "@/features/organizations/remember-organization";
import { acceptInvitationRequest, createInvitationRequest, revokeInvitationRequest } from "./api";
import { createInvitationFailure, inviteProblemFor, revokeInvitationMessage } from "./messages";
import type { InvitationFailure, InviteProblem } from "./messages";

export type CreateInvitationResult =
  { ok: true; acceptUrl: string; email: string } | ({ ok: false } & InvitationFailure);

export interface AcceptInvitationResult {
  ok: false;
  problem: InviteProblem;
  requestId?: string;
}

export interface RevokeInvitationResult {
  ok: boolean;
  error?: string;
}

const idSchema = z.uuid();

function signInIfExpired(error: ApiError): void {
  if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") redirect("/sign-in");
}

/**
 * Server Action: validates again (never trust the client), calls the API and returns the link.
 * The link carries the token and is returned to the inviter exactly once (D-035).
 */
export async function createInvitation(
  orgId: string,
  input: CreateInvitationRequest,
): Promise<CreateInvitationResult> {
  const id = idSchema.safeParse(orgId);
  const body = createInvitationRequestSchema.safeParse(input);
  if (!id.success) return { ok: false, formError: "That organization could not be found." };
  if (!body.success) {
    const fieldErrors: NonNullable<InvitationFailure["fieldErrors"]> = {};
    for (const issue of body.error.issues) {
      const key = issue.path[0];
      if ((key === "email" || key === "role") && fieldErrors[key] === undefined) {
        fieldErrors[key] = issue.message;
      }
    }
    return { ok: false, fieldErrors };
  }
  try {
    const created = await createInvitationRequest(id.data, body.data);
    refresh();
    return { ok: true, acceptUrl: created.acceptUrl, email: created.invitation.email };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    signInIfExpired(error);
    return { ok: false, ...createInvitationFailure(error) };
  }
}

export async function revokeInvitation(
  orgId: string,
  invitationId: string,
): Promise<RevokeInvitationResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, invitationId]);
  if (!ids.success) return { ok: false, error: "That invitation could not be found." };
  try {
    await revokeInvitationRequest(ids.data[0], ids.data[1]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    signInIfExpired(error);
    return { ok: false, error: revokeInvitationMessage(error) };
  }
  refresh();
  return { ok: true };
}

/**
 * Server Action for the invitee. On success it remembers the organization and redirects to the
 * app; on failure it returns the problem to show. The token is only passed through, never logged.
 */
export async function acceptInvitation(token: string): Promise<AcceptInvitationResult> {
  const parsed = invitationTokenRequestSchema.safeParse({ token });
  if (!parsed.success) return { ok: false, problem: "not_found" };

  let organizationId: string;
  try {
    organizationId = (await acceptInvitationRequest(parsed.data.token)).organizationId;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // A signed-out invitee goes back through sign-in, which returns them to this invitation.
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") {
      redirect(`/sign-in?next=${encodeURIComponent(`/invite?token=${parsed.data.token}`)}`);
    }
    return {
      ok: false,
      problem: inviteProblemFor(error),
      ...(error.requestId === undefined ? {} : { requestId: error.requestId }),
    };
  }
  await rememberOrganization(organizationId);
  redirect("/app");
}
