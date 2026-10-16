import "server-only";
import { cache } from "react";
import { companyPageSchema, companySchema } from "@atlas/contracts";
import type {
  ArchiveCompanyRequest,
  Company,
  CreateCompanyRequest,
  Member,
  UpdateCompanyRequest,
} from "@atlas/contracts";
import { listMembers } from "@/features/members/api";
import { apiFetch } from "@/lib/api/server";
import { createClient } from "@/lib/supabase/server";
import { toApiQuery } from "./list-params";
import type { CompanyListParams } from "./list-params";

const companiesPath = (orgId: string) =>
  `/api/v1/organizations/${encodeURIComponent(orgId)}/companies`;

export async function listCompanies(orgId: string, params: CompanyListParams, userId: string) {
  const query = toApiQuery(params, userId);
  return apiFetch(`${companiesPath(orgId)}?${query.toString()}`, { schema: companyPageSchema });
}

export async function getCompany(orgId: string, companyId: string): Promise<Company> {
  return apiFetch(`${companiesPath(orgId)}/${encodeURIComponent(companyId)}`, {
    schema: companySchema,
  });
}

export async function createCompanyRequest(
  orgId: string,
  body: CreateCompanyRequest,
): Promise<Company> {
  return apiFetch(companiesPath(orgId), { method: "POST", body, schema: companySchema });
}

export async function updateCompanyRequest(
  orgId: string,
  companyId: string,
  body: UpdateCompanyRequest,
): Promise<Company> {
  return apiFetch(`${companiesPath(orgId)}/${encodeURIComponent(companyId)}`, {
    method: "PATCH",
    body,
    schema: companySchema,
  });
}

export async function setCompanyArchivedRequest(
  orgId: string,
  companyId: string,
  archived: boolean,
  body: ArchiveCompanyRequest,
): Promise<Company> {
  return apiFetch(
    `${companiesPath(orgId)}/${encodeURIComponent(companyId)}/${archived ? "archive" : "unarchive"}`,
    { method: "POST", body, schema: companySchema },
  );
}

/** The org's members (first page, max size), for owner filters and selects. Once per request. */
export const listOrgMembers = cache(async (orgId: string): Promise<Member[]> => {
  const page = await listMembers(orgId, undefined, 100);
  return page.items;
});

/** The signed-in user's id from the verified session claims; `null` when signed out. */
export const getSignedInUserId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub ?? null;
});

/** The first `limit` active companies whose name matches `q`, by name (company combobox, D-049). */
export async function searchCompanies(orgId: string, q: string, limit: number) {
  const query = new URLSearchParams({ limit: String(limit), sort: "name", archived: "active" });
  if (q !== "") query.set("q", q);
  return apiFetch(`${companiesPath(orgId)}?${query.toString()}`, { schema: companyPageSchema });
}
