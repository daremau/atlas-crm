import { z } from "zod";
import { pageSchema } from "./pagination.js";
import { ROLES } from "./roles.js";

const ROLE_MESSAGE = "Choose a role: Owner, Admin, Manager or Sales rep";

/** A member of an organization, as listed to co-members. */
export const memberSchema = z.object({
  userId: z.uuid(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  role: z.enum(ROLES),
  joinedAt: z.iso.datetime({ offset: true }),
});

export type Member = z.infer<typeof memberSchema>;

/**
 * `PATCH /organizations/:orgId/members/:userId`. Strict: only `role` is accepted, so a client can
 * never smuggle in server-owned fields (mass assignment, AGENTS.md section 9).
 */
export const updateMemberRoleRequestSchema = z.strictObject(
  {
    role: z.enum(ROLES, { error: ROLE_MESSAGE }),
  },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys" ? "Only the role can be changed" : undefined,
  },
);

export type UpdateMemberRoleRequest = z.infer<typeof updateMemberRoleRequestSchema>;

export const memberPageSchema = pageSchema(memberSchema);
