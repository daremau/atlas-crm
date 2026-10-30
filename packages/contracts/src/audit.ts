import { z } from "zod";

/**
 * Audit reads (CRM-033, D-076). `audit_events` is append-only: the API only lists, newest first.
 * `beforeData`/`afterData` hold whitelisted snapshots (identity, ownership, money, lifecycle —
 * never prose), `metadata` is reserved for RPC context.
 */
export const AUDIT_ENTITY_TYPES = [
  "deal",
  "task",
  "company",
  "contact",
  "member",
  "invitation",
  "organization",
] as const;

export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

const jsonSnapshot = z.record(z.string(), z.unknown()).nullable();

export const auditEventSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  actorId: z.uuid().nullable(),
  entityType: z.enum(AUDIT_ENTITY_TYPES),
  entityId: z.uuid(),
  action: z.string().min(1).max(100),
  beforeData: jsonSnapshot,
  afterData: jsonSnapshot,
  metadata: jsonSnapshot,
  createdAt: z.iso.datetime({ offset: true }),
});

export type AuditEvent = z.infer<typeof auditEventSchema>;

/**
 * `GET /organizations/:orgId/audit-events` query. Cursor is opaque and only valid without filter
 * changes in practice (a new filter set starts from the first page: changing filters drops it).
 */
export const auditListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(512).optional(),
  entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
  action: z.string().trim().min(1).max(100).optional(),
  actorId: z.uuid().optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});

export type AuditListQuery = z.infer<typeof auditListQuerySchema>;

export const auditPageSchema = z.object({
  items: z.array(auditEventSchema),
  nextCursor: z.string().nullable(),
});

export type AuditPage = z.infer<typeof auditPageSchema>;
