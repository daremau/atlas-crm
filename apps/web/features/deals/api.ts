import "server-only";
import { cache } from "react";
import { dealPageSchema, dealSchema } from "@atlas/contracts";
import type {
  ArchiveDealRequest,
  CreateDealRequest,
  Deal,
  MoveDealRequest,
  UpdateDealRequest,
} from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";
import { toApiQuery } from "./list-params";
import type { DealListParams } from "./list-params";

const dealsPath = (orgId: string) => `/api/v1/organizations/${encodeURIComponent(orgId)}/deals`;

export async function listDeals(
  orgId: string,
  params: DealListParams,
  userId: string,
  limit?: number,
) {
  const query = toApiQuery(params, userId, limit);
  return apiFetch(`${dealsPath(orgId)}?${query.toString()}`, { schema: dealPageSchema });
}

/**
 * The first `limit` active deals of one company or contact, newest first (the "Deals" section on
 * their detail pages).
 */
export async function listRelatedDeals(
  orgId: string,
  filter: { companyId: string } | { contactId: string },
  limit: number,
) {
  const query = new URLSearchParams({
    limit: String(limit),
    sort: "createdAt",
    archived: "active",
  });
  if ("companyId" in filter) query.set("companyId", filter.companyId);
  else query.set("contactId", filter.contactId);
  return apiFetch(`${dealsPath(orgId)}?${query.toString()}`, { schema: dealPageSchema });
}

/**
 * One deal by id. Deduplicated per request with `cache` (CRM-075, D-116): the deal detail page
 * fetches it in both `generateMetadata` and the page body, and `request.ts` uses
 * `cache: "no-store"`, so this is the only dedup. Same convention as `listPipelines`,
 * `getOrganizationContext` and `getCurrentMembership`.
 */
export const getDeal = cache(async (orgId: string, dealId: string): Promise<Deal> => {
  return apiFetch(`${dealsPath(orgId)}/${encodeURIComponent(dealId)}`, { schema: dealSchema });
});

export async function createDealRequest(orgId: string, body: CreateDealRequest): Promise<Deal> {
  return apiFetch(dealsPath(orgId), { method: "POST", body, schema: dealSchema });
}

export async function updateDealRequest(
  orgId: string,
  dealId: string,
  body: UpdateDealRequest,
): Promise<Deal> {
  return apiFetch(`${dealsPath(orgId)}/${encodeURIComponent(dealId)}`, {
    method: "PATCH",
    body,
    schema: dealSchema,
  });
}

export async function setDealArchivedRequest(
  orgId: string,
  dealId: string,
  archived: boolean,
  body: ArchiveDealRequest,
): Promise<Deal> {
  return apiFetch(
    `${dealsPath(orgId)}/${encodeURIComponent(dealId)}/${archived ? "archive" : "unarchive"}`,
    { method: "POST", body, schema: dealSchema },
  );
}

export async function moveDealRequest(
  orgId: string,
  dealId: string,
  body: MoveDealRequest,
): Promise<Deal> {
  return apiFetch(`${dealsPath(orgId)}/${encodeURIComponent(dealId)}/move`, {
    method: "POST",
    body,
    schema: dealSchema,
  });
}
