import { z } from "zod";
import {
  SORT_DIRECTIONS,
  expectedVersionField,
  nullableText,
  ownerIdField,
  strictOptions,
} from "./company.js";
import type { SortDirection } from "./company.js";
import {
  compareMoney,
  currencySchema,
  moneyAmountResponseSchema,
  moneyAmountSchema,
} from "./money.js";
import { pageSchema } from "./pagination.js";
import { STAGE_TYPES } from "./pipeline.js";

/**
 * Deals (CRM-021, D-052 to D-054). Field limits mirror the `deals` check constraints. `value` is a
 * decimal string (money.ts). The stage and pipeline can be chosen on create only; afterwards a deal
 * changes stage through CRM-024's move endpoint, so the update schema has no such keys and the
 * strict object rejects them. `closedAt`, `version` and timestamps are server-owned.
 */

const nameField = z
  .string({ error: "Enter a deal name" })
  .trim()
  .min(1, "Enter a deal name")
  .max(200, "Name must be 200 characters or fewer");

const companyIdField = z.uuid({ error: "Choose a valid company" }).nullable();
const contactIdField = z.uuid({ error: "Choose a valid contact" }).nullable();
const DATE_MESSAGE = "Enter a date like 2027-01-31";

// `YYYY-MM-DD`; an empty string clears it, like the other optional text fields.
const expectedCloseDateField = z
  .union([z.literal("").transform(() => null), z.iso.date({ error: DATE_MESSAGE })], {
    error: DATE_MESSAGE,
  })
  .nullable();

const writableShape = {
  name: nameField,
  description: nullableText({ label: "Description", max: 10000 }),
  value: moneyAmountSchema,
  currency: currencySchema,
  expectedCloseDate: expectedCloseDateField,
  companyId: companyIdField,
  primaryContactId: contactIdField,
  ownerId: ownerIdField,
};

const WRITABLE_KEYS =
  "name, description, value, currency, expectedCloseDate, companyId, primaryContactId and ownerId";

/**
 * `POST /organizations/:orgId/deals`. `pipelineId` and `stageId` are optional: they default to the
 * organization's default pipeline and its first OPEN stage. A stage that is not in the pipeline is
 * a 422 `STAGE_NOT_IN_PIPELINE`. When `ownerId` is omitted the API assigns the caller; an explicit
 * `null` creates an unowned deal (managers only).
 */
export const createDealRequestSchema = z.strictObject(
  {
    name: writableShape.name,
    description: writableShape.description.optional(),
    value: writableShape.value.optional(),
    currency: writableShape.currency.optional(),
    expectedCloseDate: writableShape.expectedCloseDate.optional(),
    companyId: writableShape.companyId.optional(),
    primaryContactId: writableShape.primaryContactId.optional(),
    ownerId: writableShape.ownerId.optional(),
    pipelineId: z.uuid({ error: "Choose a valid pipeline" }).optional(),
    stageId: z.uuid({ error: "Choose a valid stage" }).optional(),
  },
  strictOptions(`${WRITABLE_KEYS}, pipelineId and stageId`),
);

export type CreateDealRequest = z.infer<typeof createDealRequestSchema>;

/**
 * `PATCH /organizations/:orgId/deals/:dealId` (D-044). `expectedVersion` is mandatory. An omitted
 * key is left unchanged; `null` clears an optional field. There is no pipeline or stage key (D-052).
 */
export const updateDealRequestSchema = z
  .strictObject(
    {
      expectedVersion: expectedVersionField,
      name: writableShape.name.optional(),
      description: writableShape.description.optional(),
      value: writableShape.value.optional(),
      currency: writableShape.currency.optional(),
      expectedCloseDate: writableShape.expectedCloseDate.optional(),
      companyId: writableShape.companyId.optional(),
      primaryContactId: writableShape.primaryContactId.optional(),
      ownerId: writableShape.ownerId.optional(),
    },
    strictOptions(`expectedVersion, ${WRITABLE_KEYS}`),
  )
  .refine(
    (body) => Object.keys(body).some((key) => key !== "expectedVersion"),
    "Change at least one field",
  );

export type UpdateDealRequest = z.infer<typeof updateDealRequestSchema>;

/** Body of `POST .../deals/:dealId/archive` and `/unarchive`. */
export const archiveDealRequestSchema = z.strictObject(
  { expectedVersion: expectedVersionField },
  strictOptions("expectedVersion"),
);

export type ArchiveDealRequest = z.infer<typeof archiveDealRequestSchema>;

/**
 * `POST /organizations/:orgId/deals/:dealId/move` (CRM-024). Moves the deal to another stage of its
 * own pipeline. `expectedVersion` is the optimistic-concurrency check; moving to the stage the deal
 * is already in is an idempotent no-op (after the version check).
 */
export const moveDealRequestSchema = z.strictObject(
  { stageId: z.uuid({ error: "Choose a valid stage" }), expectedVersion: expectedVersionField },
  strictOptions("stageId, expectedVersion"),
);

export type MoveDealRequest = z.infer<typeof moveDealRequestSchema>;

export const dealSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  /** Decimal string with exactly two decimals, e.g. "1250.50" (D-053). */
  value: moneyAmountResponseSchema,
  currency: z.string(),
  expectedCloseDate: z.iso.date().nullable(),
  /** Set by the database while the deal sits in a WON or LOST stage, otherwise null. */
  closedAt: z.iso.datetime({ offset: true }).nullable(),
  companyId: z.uuid().nullable(),
  company: z.object({ id: z.uuid(), name: z.string(), archived: z.boolean() }).nullable(),
  primaryContactId: z.uuid().nullable(),
  primaryContact: z
    .object({ id: z.uuid(), fullName: z.string(), archived: z.boolean() })
    .nullable(),
  ownerId: z.uuid().nullable(),
  pipelineId: z.uuid(),
  pipeline: z.object({ id: z.uuid(), name: z.string() }),
  stageId: z.uuid(),
  stage: z.object({ id: z.uuid(), name: z.string(), type: z.enum(STAGE_TYPES) }),
  version: z.number().int(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type Deal = z.infer<typeof dealSchema>;

export const dealPageSchema = pageSchema(dealSchema);

export const DEAL_SORTS = ["name", "createdAt", "updatedAt", "value"] as const;
export const DEAL_ARCHIVED_FILTERS = ["active", "archived", "all"] as const;
export const DEAL_STATUSES = ["open", "won", "lost", "all"] as const;

export type DealSort = (typeof DEAL_SORTS)[number];
export type DealStatus = (typeof DEAL_STATUSES)[number];

/** Names sort A to Z by default; dates and values sort newest or largest first. */
export function defaultDealDirection(sort: DealSort): SortDirection {
  return sort === "name" ? "asc" : "desc";
}

/**
 * `GET /organizations/:orgId/deals` query. `cursor` is opaque and only valid for the same
 * `sort`/`dir` it was minted for (400 otherwise). `status` filters by the stage type (open, won,
 * lost). `contactId` filters on the primary contact. `q` is a case-insensitive substring match on
 * the name; `%`, `_` and `\` are literal.
 */
export const dealListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.string().min(1).max(512).optional(),
    sort: z.enum(DEAL_SORTS).default("createdAt"),
    dir: z.enum(SORT_DIRECTIONS).optional(),
    pipelineId: z.uuid().optional(),
    stageId: z.uuid().optional(),
    status: z.enum(DEAL_STATUSES).default("all"),
    ownerId: z.uuid().optional(),
    companyId: z.uuid().optional(),
    contactId: z.uuid().optional(),
    archived: z.enum(DEAL_ARCHIVED_FILTERS).default("active"),
    q: z
      .string()
      .trim()
      .max(100, "Search text must be 100 characters or fewer")
      .optional()
      .transform((value) => (value === "" ? undefined : value)),
    minValue: moneyAmountSchema.optional(),
    maxValue: moneyAmountSchema.optional(),
    closeFrom: z.iso.date({ error: DATE_MESSAGE }).optional(),
    closeTo: z.iso.date({ error: DATE_MESSAGE }).optional(),
  })
  .refine(
    (query) =>
      query.minValue === undefined ||
      query.maxValue === undefined ||
      compareMoney(query.minValue, query.maxValue) <= 0,
    {
      error: "The minimum value must not be more than the maximum value",
      path: ["minValue"],
    },
  )
  .refine(
    (query) =>
      query.closeFrom === undefined ||
      query.closeTo === undefined ||
      query.closeFrom <= query.closeTo,
    {
      error: "The start date must not be after the end date",
      path: ["closeFrom"],
    },
  )
  .transform((query) => ({ ...query, dir: query.dir ?? defaultDealDirection(query.sort) }));

export type DealListQuery = z.infer<typeof dealListQuerySchema>;
