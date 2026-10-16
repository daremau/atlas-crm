import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { INVITATION_TOKEN_LENGTH, invitationTokenRequestSchema } from "@atlas/contracts";
import { generateInvitationToken, hashInvitationToken } from "./token.js";

describe("invitation tokens", () => {
  it("is 43 base64url characters and satisfies the contract schema", () => {
    for (let i = 0; i < 50; i += 1) {
      const { token } = generateInvitationToken();
      expect(token).toHaveLength(INVITATION_TOKEN_LENGTH);
      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(invitationTokenRequestSchema.safeParse({ token }).success).toBe(true);
    }
  });

  it("never repeats", () => {
    const tokens = new Set(Array.from({ length: 200 }, () => generateInvitationToken().token));
    expect(tokens.size).toBe(200);
  });

  it("hashes to lowercase hex sha256, deterministically", () => {
    const { token, tokenHash } = generateInvitationToken();
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInvitationToken(token)).toBe(tokenHash);
    expect(tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(tokenHash).not.toContain(token);
    expect(hashInvitationToken("a")).toBe(
      "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
    );
  });
});
