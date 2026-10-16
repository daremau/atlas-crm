import { z } from "zod";
import { pageSchema } from "./pagination.js";
import { ROLES } from "./roles.js";

const ROLE_MESSAGE = "Choose a role: Owner, Admin, Manager or Sales rep";

/** 32 random bytes, base64url without padding (D-036). */
export const INVITATION_TOKEN_LENGTH = 43;

/**
 * `POST /organizations/:orgId/invitations`. Strict allow-list: only `email` and `role`, so a client
 * can never set `invited_by`, expiry or any other server-owned field.
 */
export const createInvitationRequestSchema = z.strictObject(
  {
    email: z
      .string({ error: "Enter an email address" })
      .trim()
      .toLowerCase()
      .pipe(z.email("Enter a valid email address")),
    role: z.enum(ROLES, { error: ROLE_MESSAGE }),
  },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys" ? "Only the email and role can be set" : undefined,
  },
);

export type CreateInvitationRequest = z.infer<typeof createInvitationRequestSchema>;

/** A pending invitation as listed to organization managers. Never carries the token or its hash. */
export const invitationSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: z.enum(ROLES),
  invitedBy: z.object({ userId: z.uuid(), displayName: z.string() }).nullable(),
  expiresAt: z.iso.datetime({ offset: true }),
  createdAt: z.iso.datetime({ offset: true }),
  status: z.enum(["pending", "expired"]),
});

export type Invitation = z.infer<typeof invitationSchema>;

export const invitationPageSchema = pageSchema(invitationSchema);

/** `acceptUrl` carries the raw token and is returned exactly once, on creation (D-035). */
export const createInvitationResponseSchema = z.object({
  invitation: invitationSchema,
  acceptUrl: z.url(),
});

export type CreateInvitationResponse = z.infer<typeof createInvitationResponseSchema>;

/** Body of `POST /invitations/preview` and `/invitations/accept`. The token never goes in a URL. */
export const invitationTokenRequestSchema = z.strictObject(
  {
    token: z
      .string({ error: "This invitation link is not valid" })
      .length(INVITATION_TOKEN_LENGTH, "This invitation link is not valid")
      .regex(/^[A-Za-z0-9_-]+$/, "This invitation link is not valid"),
  },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys" ? "Only the token can be sent" : undefined,
  },
);

export type InvitationTokenRequest = z.infer<typeof invitationTokenRequestSchema>;

/** What a token holder may learn before accepting. Deliberately omits the invited email. */
export const invitationPreviewSchema = z.object({
  organizationName: z.string(),
  role: z.enum(ROLES),
  inviterName: z.string().nullable(),
  expiresAt: z.iso.datetime({ offset: true }),
  status: z.enum(["pending", "expired", "accepted", "revoked"]),
});

export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

export const acceptInvitationResponseSchema = z.object({
  organizationId: z.uuid(),
  role: z.enum(ROLES),
});

export type AcceptInvitationResponse = z.infer<typeof acceptInvitationResponseSchema>;
