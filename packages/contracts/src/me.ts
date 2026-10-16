import { z } from "zod";
import { CAPABILITIES } from "./authz.js";
import { ROLES } from "./roles.js";

/** `GET /api/v1/me`: the signed-in user's identity and profile. */
export const meResponseSchema = z.object({
  id: z.uuid(),
  email: z.string().min(1),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
});

export type MeResponse = z.infer<typeof meResponseSchema>;

/** `GET /api/v1/organizations/:orgId/me`: the caller's role and capabilities in that organization. */
export const organizationMembershipSchema = z.object({
  organizationId: z.uuid(),
  role: z.enum(ROLES),
  capabilities: z.array(z.enum(CAPABILITIES)),
});

export type OrganizationMembership = z.infer<typeof organizationMembershipSchema>;
