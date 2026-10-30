import "server-only";
import { auditPageSchema } from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";
import { toApiQuery } from "./list-params";
import type { AuditListParams } from "./list-params";

export async function listAuditEvents(orgId: string, params: AuditListParams, userId: string) {
  const query = toApiQuery(params, userId);
  return apiFetch(
    `/api/v1/organizations/${encodeURIComponent(orgId)}/audit-events?${query.toString()}`,
    {
      schema: auditPageSchema,
    },
  );
}
