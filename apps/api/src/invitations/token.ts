import { createHash, randomBytes } from "node:crypto";

/**
 * Invitation tokens (D-036). The raw token is 32 random bytes, base64url-encoded (43 characters).
 * Only its sha256 hex digest is ever stored; the raw token reaches the database never and the
 * logs never.
 */
const TOKEN_BYTES = 32;

export interface GeneratedInvitationToken {
  /** Shown to the inviter once, inside `acceptUrl`. */
  token: string;
  /** What Postgres stores: lowercase hex sha256 of `token`. */
  tokenHash: string;
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateInvitationToken(): GeneratedInvitationToken {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, tokenHash: hashInvitationToken(token) };
}
