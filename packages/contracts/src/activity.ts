import { z } from "zod";
import { strictOptions } from "./company.js";
import { pageSchema } from "./pagination.js";

/**
 * Activities (CRM-026, D-061, D-062): an append-only interaction log. Clients create the four user
 * types; SYSTEM entries are written only by database RPCs (for example a deal stage move) and are
 * never accepted from a request. Limits mirror the `activities` check constraints.
 */

export const ACTIVITY_TYPES = ["NOTE", "CALL", "MEETING", "EMAIL", "SYSTEM"] as const;
export const USER_ACTIVITY_TYPES = ["NOTE", "CALL", "MEETING", "EMAIL"] as const;

export const activityTypeSchema = z.enum(ACTIVITY_TYPES);
export const userActivityTypeSchema = z.enum(USER_ACTIVITY_TYPES, {
  error: "Choose a note, call, meeting or email",
});

export type ActivityType = z.infer<typeof activityTypeSchema>;
export type UserActivityType = z.infer<typeof userActivityTypeSchema>;

/** How far ahead of the server clock `occurredAt` may be (clock skew allowance). */
export const OCCURRED_AT_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

const FUTURE_MESSAGE =
  "An activity records something that already happened. Use a task for future work";
const LINK_MESSAGE = "Link the activity to a company, a contact or a deal";

const bodyField = z
  .string({ error: "Enter some text" })
  .trim()
  .min(1, "Enter some text")
  .max(10000, "Text must be 10000 characters or fewer");

const occurredAtField = z.iso
  .datetime({ offset: true, error: "Enter a valid date and time" })
  .refine(
    (value) => new Date(value).getTime() <= Date.now() + OCCURRED_AT_FUTURE_TOLERANCE_MS,
    FUTURE_MESSAGE,
  );

const CREATE_KEYS = "type, body, occurredAt, companyId, contactId and dealId";

/**
 * `POST /organizations/:orgId/activities`. `occurredAt` defaults to now on the server. At least one
 * link is required. `actorId`, `organizationId` and `metadata` are server-owned and rejected.
 */
export const createActivityRequestSchema = z
  .strictObject(
    {
      type: userActivityTypeSchema,
      body: bodyField,
      occurredAt: occurredAtField.optional(),
      companyId: z.uuid({ error: "Choose a valid company" }).optional(),
      contactId: z.uuid({ error: "Choose a valid contact" }).optional(),
      dealId: z.uuid({ error: "Choose a valid deal" }).optional(),
    },
    strictOptions(CREATE_KEYS),
  )
  .refine(
    (body) =>
      body.companyId !== undefined || body.contactId !== undefined || body.dealId !== undefined,
    { message: LINK_MESSAGE, path: ["dealId"] },
  );

export type CreateActivityRequest = z.infer<typeof createActivityRequestSchema>;

/**
 * `GET /organizations/:orgId/activities`. Exactly one of `dealId`, `companyId`, `contactId`
 * selects whose timeline to list (a company timeline does not include its contacts' or deals'
 * activities; CRM-027 composes that). Newest first, keyset paged.
 */
export const activityListQuerySchema = z
  .object({
    dealId: z.uuid().optional(),
    companyId: z.uuid().optional(),
    contactId: z.uuid().optional(),
    type: activityTypeSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.string().min(1).max(512).optional(),
  })
  .refine(
    (query) =>
      [query.dealId, query.companyId, query.contactId].filter((value) => value !== undefined)
        .length === 1,
    { message: "Filter by exactly one of dealId, companyId or contactId", path: ["dealId"] },
  );

export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;

/** Metadata of the SYSTEM entry a stage move writes (names are snapshots at move time). */
export const stageChangedMetadataSchema = z.object({
  kind: z.literal("deal.stage_changed"),
  fromStageId: z.uuid(),
  toStageId: z.uuid(),
  fromStageName: z.string(),
  toStageName: z.string(),
});

/** Metadata of the SYSTEM entry `complete_task` writes (CRM-028; the title is a snapshot). */
export const taskCompletedMetadataSchema = z.object({
  kind: z.literal("task.completed"),
  taskId: z.uuid(),
  title: z.string(),
});

export const activityMetadataSchema = z.discriminatedUnion("kind", [
  stageChangedMetadataSchema,
  taskCompletedMetadataSchema,
]);

export type ActivityMetadata = z.infer<typeof activityMetadataSchema>;

export const activitySchema = z.object({
  id: z.uuid(),
  type: activityTypeSchema,
  /** Null for SYSTEM entries, which carry `metadata` instead. */
  body: z.string().nullable(),
  metadata: activityMetadataSchema.nullable(),
  occurredAt: z.iso.datetime({ offset: true }),
  createdAt: z.iso.datetime({ offset: true }),
  /** Null when the author's account no longer exists. */
  actorId: z.uuid().nullable(),
  companyId: z.uuid().nullable(),
  contactId: z.uuid().nullable(),
  dealId: z.uuid().nullable(),
});

export type Activity = z.infer<typeof activitySchema>;

export const activityPageSchema = pageSchema(activitySchema);
