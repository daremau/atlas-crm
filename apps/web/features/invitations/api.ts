import "server-only";
import {
  acceptInvitationResponseSchema,
  createInvitationResponseSchema,
  invitationPageSchema,
  invitationPreviewSchema,
} from "@atlas/contracts";
import type { CreateInvitationRequest } from "@atlas/contracts";
import { apiFetch, apiFetchNoContent } from "@/lib/api/server";

const invitationsPath = (orgId: string) =>
  `/api/v1/organizations/${encodeURIComponent(orgId)}/invitations`;

export async function listInvitations(orgId: string, cursor: string | undefined) {
  const query = new URLSearchParams({ limit: "25" });
  if (cursor !== undefined) query.set("cursor", cursor);
  return apiFetch(`${invitationsPath(orgId)}?${query.toString()}`, {
    schema: invitationPageSchema,
  });
}

export async function createInvitationRequest(orgId: string, input: CreateInvitationRequest) {
  return apiFetch(invitationsPath(orgId), {
    method: "POST",
    body: input,
    schema: createInvitationResponseSchema,
  });
}

export async function revokeInvitationRequest(orgId: string, invitationId: string) {
  await apiFetchNoContent(`${invitationsPath(orgId)}/${encodeURIComponent(invitationId)}`, {
    method: "DELETE",
  });
}

/** The token goes in the JSON body, never in an API URL (D-036). */
export async function previewInvitationRequest(token: string) {
  return apiFetch("/api/v1/invitations/preview", {
    method: "POST",
    body: { token },
    schema: invitationPreviewSchema,
  });
}

export async function acceptInvitationRequest(token: string) {
  return apiFetch("/api/v1/invitations/accept", {
    method: "POST",
    body: { token },
    schema: acceptInvitationResponseSchema,
  });
}
