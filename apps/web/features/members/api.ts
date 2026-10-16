import "server-only";
import { memberPageSchema, memberSchema } from "@atlas/contracts";
import type { Member, Role } from "@atlas/contracts";
import { apiFetch, apiFetchNoContent } from "@/lib/api/server";

const membersPath = (orgId: string) => `/api/v1/organizations/${encodeURIComponent(orgId)}/members`;

export async function listMembers(orgId: string, cursor: string | undefined, limit = 25) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor !== undefined) query.set("cursor", cursor);
  return apiFetch(`${membersPath(orgId)}?${query.toString()}`, { schema: memberPageSchema });
}

export async function changeMemberRoleRequest(
  orgId: string,
  userId: string,
  role: Role,
): Promise<Member> {
  return apiFetch(`${membersPath(orgId)}/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: { role },
    schema: memberSchema,
  });
}

export async function removeMemberRequest(orgId: string, userId: string): Promise<void> {
  await apiFetchNoContent(`${membersPath(orgId)}/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}
