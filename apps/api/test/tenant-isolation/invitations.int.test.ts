import { cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTenants,
  expectDomainError,
  expectPgError,
  PERMISSION_DENIED,
  randomTokenHash,
} from "./fixture.js";
import type { Tenants } from "./fixture.js";

let t: Tenants;
let invitationId: string;
const tokenHash = randomTokenHash();
const invitee = `someone-${randomTokenHash().slice(0, 12)}@example.com`;

beforeAll(async () => {
  t = await createTenants();
  const res = await t.a.client.rpc("create_invitation", {
    p_org_id: t.orgA.id,
    p_email: invitee,
    p_role: "MANAGER",
    p_token_hash: tokenHash,
  });
  expect(res.error).toBeNull();
  invitationId = res.data?.id ?? "";
  expect(invitationId).not.toBe("");
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("organization_invitations: tenant isolation straight through PostgREST + RLS", () => {
  it("positive control: owner and admin of A see the invitation; a manager does not", async () => {
    for (const user of [t.a, t.adminA]) {
      const res = await user.client
        .from("organization_invitations")
        .select("id")
        .eq("organization_id", t.orgA.id);
      expect(res.error).toBeNull();
      expect(res.data?.map((i) => i.id)).toEqual([invitationId]);
    }
    const manager = await t.managerA.client
      .from("organization_invitations")
      .select("id")
      .eq("organization_id", t.orgA.id);
    expect(manager.error).toBeNull();
    expect(manager.data).toEqual([]);
  });

  it("B selecting A's invitations gets 0 rows", async () => {
    const res = await t.b.client
      .from("organization_invitations")
      .select("id")
      .eq("organization_id", t.orgA.id);
    expect(res.error).toBeNull();
    expect(res.data).toEqual([]);
  });

  it("nobody can select token_hash: 42501 for A's owner and for B alike", async () => {
    expectPgError(
      await t.a.client.from("organization_invitations").select("token_hash"),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.b.client.from("organization_invitations").select("token_hash"),
      PERMISSION_DENIED,
    );
    expectPgError(await t.a.client.from("organization_invitations").select("*"), PERMISSION_DENIED);
  });

  it("direct writes are denied (42501) for B and for A's owner", async () => {
    for (const user of [t.b, t.a]) {
      expectPgError(
        await user.client.from("organization_invitations").insert({
          organization_id: t.orgA.id,
          email: "x@example.com",
          role: "OWNER",
          token_hash: randomTokenHash(),
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        }),
        PERMISSION_DENIED,
      );
      expectPgError(
        await user.client
          .from("organization_invitations")
          .update({ role: "OWNER" })
          .eq("id", invitationId),
        PERMISSION_DENIED,
      );
      expectPgError(
        await user.client.from("organization_invitations").delete().eq("id", invitationId),
        PERMISSION_DENIED,
      );
    }
  });

  it("create_invitation / revoke_invitation for org A as B raise NOT_FOUND", async () => {
    expectDomainError(
      await t.b.client.rpc("create_invitation", {
        p_org_id: t.orgA.id,
        p_email: "evil@example.com",
        p_role: "SALES_REP",
        p_token_hash: randomTokenHash(),
      }),
      "NOT_FOUND",
    );
    expectDomainError(
      await t.b.client.rpc("revoke_invitation", {
        p_org_id: t.orgA.id,
        p_invitation_id: invitationId,
      }),
      "NOT_FOUND",
    );
    const row = await getAdminClient()
      .from("organization_invitations")
      .select("revoked_at")
      .eq("id", invitationId)
      .single();
    expect(row.data?.revoked_at).toBeNull();
  });

  it("a manager of A is FORBIDDEN, not NOT_FOUND: membership is known, capability is missing", async () => {
    expectDomainError(
      await t.managerA.client.rpc("revoke_invitation", {
        p_org_id: t.orgA.id,
        p_invitation_id: invitationId,
      }),
      "FORBIDDEN",
    );
  });

  it("list_invitations for org A as B is empty (and as A has the pending invitation)", async () => {
    const b = await t.b.client.rpc("list_invitations", { p_org_id: t.orgA.id, p_limit: 50 });
    expect(b.error).toBeNull();
    expect(b.data).toEqual([]);
    const a = await t.a.client.rpc("list_invitations", { p_org_id: t.orgA.id, p_limit: 50 });
    expect(a.data?.map((i) => i.id)).toEqual([invitationId]);
  });

  it("B cannot accept an invitation addressed to someone else (INVITATION_EMAIL_MISMATCH)", async () => {
    expectDomainError(
      await t.b.client.rpc("accept_invitation", { p_token_hash: tokenHash }),
      "INVITATION_EMAIL_MISMATCH",
    );
    const row = await getAdminClient()
      .from("organization_invitations")
      .select("accepted_at")
      .eq("id", invitationId)
      .single();
    expect(row.data?.accepted_at).toBeNull();
    const membership = await getAdminClient()
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", t.orgA.id)
      .eq("user_id", t.b.id);
    expect(membership.data).toEqual([]);
  });

  it("an unknown token is INVITATION_NOT_FOUND and the preview returns no rows", async () => {
    const stranger = await createTestUser({ displayName: "Stranger" });
    expectDomainError(
      await stranger.client.rpc("accept_invitation", { p_token_hash: randomTokenHash() }),
      "INVITATION_NOT_FOUND",
    );
    const preview = await stranger.client.rpc("get_invitation_preview", {
      p_token_hash: randomTokenHash(),
    });
    expect(preview.error).toBeNull();
    expect(preview.data).toEqual([]);
  });
});
