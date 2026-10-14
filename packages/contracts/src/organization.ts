import { z } from "zod";
import { ROLES } from "./roles.js";
import { pageSchema } from "./pagination.js";

/** Same rule as the `organizations.slug` check constraint: lowercase words joined by hyphens. */
const SLUG_LENGTH_MESSAGE = "URL name must be 3–48 characters";

export const organizationSlugSchema = z
  .string({ error: "Enter a URL name" })
  .trim()
  .toLowerCase()
  .min(3, SLUG_LENGTH_MESSAGE)
  .max(48, SLUG_LENGTH_MESSAGE)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens.");

export const organizationNameSchema = z
  .string({ error: "Enter an organization name" })
  .trim()
  .min(1, "Enter an organization name")
  .max(100, "Name must be 100 characters or fewer");

/**
 * `POST /api/v1/organizations`. Strict: unknown keys are rejected so a client can never smuggle
 * server-owned fields such as `createdBy` or `role` (mass assignment, AGENTS.md section 9).
 */
export const createOrganizationRequestSchema = z.strictObject({
  name: organizationNameSchema,
  slug: organizationSlugSchema,
});

export type CreateOrganizationRequest = z.infer<typeof createOrganizationRequestSchema>;

/** An organization as seen by the caller; `role` is the caller's own role in it. */
export const organizationSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  role: z.enum(ROLES),
  createdAt: z.iso.datetime({ offset: true }),
});

export type Organization = z.infer<typeof organizationSchema>;

export const organizationPageSchema = pageSchema(organizationSchema);
