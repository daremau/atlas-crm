import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import {
  organizationMembershipSchema,
  organizationPageSchema,
  organizationSchema,
} from "@atlas/contracts";
import type { OrganizationMembership } from "@atlas/contracts";
import type { CreateOrganizationRequest, Organization } from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";
import { ORG_COOKIE, resolveCurrentOrganization } from "./current-organization";

/**
 * The caller's organizations (first page, max size). Deduplicated per request with `cache`, so
 * the layout and the page share one API call. A user with more than 100 organizations would need
 * a searchable switcher; that is out of scope for now.
 */
export const listOrganizations = cache(async (): Promise<Organization[]> => {
  const page = await apiFetch("/api/v1/organizations?limit=100", {
    schema: organizationPageSchema,
  });
  return page.items;
});

export async function getOrganization(orgId: string): Promise<Organization> {
  return apiFetch(`/api/v1/organizations/${encodeURIComponent(orgId)}`, {
    schema: organizationSchema,
  });
}

export async function createOrganizationRequest(
  input: CreateOrganizationRequest,
): Promise<Organization> {
  return apiFetch("/api/v1/organizations", {
    method: "POST",
    body: input,
    schema: organizationSchema,
  });
}

/** The organizations plus the one to show, resolved from the cookie (UX only, D-028). */
export const getOrganizationContext = cache(async () => {
  const [orgs, cookieStore] = await Promise.all([listOrganizations(), cookies()]);
  const current = resolveCurrentOrganization(orgs, cookieStore.get(ORG_COOKIE)?.value);
  return { orgs, current };
});

/**
 * The caller's role and capabilities in the current organization, from
 * `GET /organizations/:orgId/me`. The UI gates controls with `can(capabilities, ...)` and never
 * derives capabilities from a role itself. Deduplicated per request, so the layout and the page
 * share one API call. `null` when the caller has no organization.
 */
export const getCurrentMembership = cache(async (): Promise<OrganizationMembership | null> => {
  const { current } = await getOrganizationContext();
  if (current === null) return null;
  return apiFetch(`/api/v1/organizations/${encodeURIComponent(current.id)}/me`, {
    schema: organizationMembershipSchema,
  });
});
