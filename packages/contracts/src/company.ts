import { z } from "zod";
import { pageSchema } from "./pagination.js";

/**
 * Companies (CRM-016). Field limits mirror the `companies` check constraints; the database is the
 * backstop, these schemas give humans a readable message first. Contacts and deals copy the shape
 * of the helpers below.
 */

export const blankToNull = (value: string): string | null => (value === "" ? null : value);

/**
 * Optional free text: trimmed, and an empty string means "none" (null). `null` is accepted too, so
 * a client can clear a field on update. Omit the key to leave it alone / unset.
 */
export function nullableText(options: { label: string; min?: number; max: number }) {
  const { label, min, max } = options;
  const lengthMessage =
    min === undefined
      ? `${label} must be ${String(max)} characters or fewer`
      : `${label} must be ${String(min)}–${String(max)} characters`;
  return z
    .string({ error: `${label} must be text` })
    .trim()
    .max(max, lengthMessage)
    .transform(blankToNull)
    .refine((value) => value === null || min === undefined || value.length >= min, lengthMessage)
    .nullable();
}

/** `https://www.Acme.com/pricing?x=1` -> `acme.com`. Mirrors the `companies.domain` check. */
export function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");
}

const DOMAIN_PATTERN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const DOMAIN_MESSAGE = "Enter a domain like acme.com";

const domainField = z
  .string({ error: DOMAIN_MESSAGE })
  .transform((value) => blankToNull(normalizeDomain(value)))
  .refine(
    (value) => value === null || (value.length <= 253 && DOMAIN_PATTERN.test(value)),
    DOMAIN_MESSAGE,
  )
  .nullable();

// Zod's URL parser, restricted to http(s) (contracts has no DOM or Node `URL` type).
const HTTP_URL = z.url({ protocol: /^https?$/ });

const websiteField = nullableText({ label: "Website", max: 2048 }).refine(
  (value) => value === null || HTTP_URL.safeParse(value).success,
  "Enter a full web address starting with http:// or https://",
);

const nameField = z
  .string({ error: "Enter a company name" })
  .trim()
  .min(1, "Enter a company name")
  .max(200, "Name must be 200 characters or fewer");

export const ownerIdField = z.uuid({ error: "Choose a valid owner" }).nullable();

export const expectedVersionField = z
  .number({ error: "expectedVersion is required" })
  .int("expectedVersion must be a whole number")
  .min(1, "expectedVersion must be at least 1");

/** Shared by every strict company body: names the actual problem for mass-assignment attempts. */
export const strictOptions = (allowed: string) => ({
  error: (issue: { code: string }) =>
    issue.code === "unrecognized_keys" ? `Only ${allowed} can be set` : undefined,
});

const CREATE_KEYS = "name, ownerId, domain, website, phone, industry and description";

/**
 * `POST /organizations/:orgId/companies`. Strict allow-list: `organizationId`, `id`, `version` and
 * timestamps are server-owned and rejected. When `ownerId` is omitted the API assigns the caller;
 * an explicit `null` creates an unowned company.
 */
export const createCompanyRequestSchema = z.strictObject(
  {
    name: nameField,
    ownerId: ownerIdField.optional(),
    domain: domainField.optional(),
    website: websiteField.optional(),
    phone: nullableText({ label: "Phone", min: 3, max: 50 }).optional(),
    industry: nullableText({ label: "Industry", min: 1, max: 100 }).optional(),
    description: nullableText({ label: "Description", max: 5000 }).optional(),
  },
  strictOptions(CREATE_KEYS),
);

export type CreateCompanyRequest = z.infer<typeof createCompanyRequestSchema>;

/**
 * `PATCH /organizations/:orgId/companies/:companyId` (D-044). `expectedVersion` is mandatory: the
 * update only applies if the record is still at that version, otherwise 409 `VERSION_CONFLICT`.
 * An omitted key is left unchanged; `null` (or an empty string) clears an optional field.
 */
export const updateCompanyRequestSchema = z
  .strictObject(
    {
      expectedVersion: expectedVersionField,
      name: nameField.optional(),
      ownerId: ownerIdField.optional(),
      domain: domainField.optional(),
      website: websiteField.optional(),
      phone: nullableText({ label: "Phone", min: 3, max: 50 }).optional(),
      industry: nullableText({ label: "Industry", min: 1, max: 100 }).optional(),
      description: nullableText({ label: "Description", max: 5000 }).optional(),
    },
    strictOptions(`expectedVersion, ${CREATE_KEYS}`),
  )
  .refine(
    (body) => Object.keys(body).some((key) => key !== "expectedVersion"),
    "Change at least one field",
  );

export type UpdateCompanyRequest = z.infer<typeof updateCompanyRequestSchema>;

/** Body of `POST .../companies/:companyId/archive` and `/unarchive`. */
export const archiveCompanyRequestSchema = z.strictObject(
  { expectedVersion: expectedVersionField },
  strictOptions("expectedVersion"),
);

export type ArchiveCompanyRequest = z.infer<typeof archiveCompanyRequestSchema>;

export const companySchema = z.object({
  id: z.uuid(),
  ownerId: z.uuid().nullable(),
  name: z.string(),
  domain: z.string().nullable(),
  website: z.string().nullable(),
  phone: z.string().nullable(),
  industry: z.string().nullable(),
  description: z.string().nullable(),
  version: z.number().int(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type Company = z.infer<typeof companySchema>;

export const companyPageSchema = pageSchema(companySchema);

export const COMPANY_SORTS = ["name", "createdAt", "updatedAt"] as const;
export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export const COMPANY_ARCHIVED_FILTERS = ["active", "archived", "all"] as const;

export type CompanySort = (typeof COMPANY_SORTS)[number];
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

/** Names sort A to Z by default; dates sort newest first. */
export function defaultDirection(sort: CompanySort): SortDirection {
  return sort === "name" ? "asc" : "desc";
}

/**
 * `GET /organizations/:orgId/companies` query. `cursor` is opaque and only valid for the same
 * `sort`/`dir` it was minted for (the API answers 400 otherwise). `q` is a case-insensitive
 * substring match on the name; `%`, `_` and `\` are literal.
 */
export const companyListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.string().min(1).max(512).optional(),
    sort: z.enum(COMPANY_SORTS).default("name"),
    dir: z.enum(SORT_DIRECTIONS).optional(),
    ownerId: z.uuid().optional(),
    industry: z.string().trim().min(1).max(100).optional(),
    archived: z.enum(COMPANY_ARCHIVED_FILTERS).default("active"),
    q: z
      .string()
      .trim()
      .max(100, "Search text must be 100 characters or fewer")
      .optional()
      .transform((value) => (value === "" ? undefined : value)),
  })
  .transform((query) => ({ ...query, dir: query.dir ?? defaultDirection(query.sort) }));

export type CompanyListQuery = z.infer<typeof companyListQuerySchema>;
