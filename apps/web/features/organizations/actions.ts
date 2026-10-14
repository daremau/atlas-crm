"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { createOrganizationRequestSchema } from "@atlas/contracts";
import { ApiError } from "@/lib/api/errors";
import { createOrganizationRequest, getOrganization } from "./api";
import { ORG_COOKIE } from "./current-organization";
import type {
  CreateOrganizationInput,
  OrganizationFormState,
  SelectOrganizationState,
} from "./schemas";

async function rememberOrganization(orgId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ORG_COOKIE, orgId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

function reference(error: ApiError): string {
  return error.requestId === undefined ? "" : ` (Reference: ${error.requestId})`;
}

/** Server Action: validates again (never trust the client), calls the API, then redirects. */
export async function createOrganization(
  input: CreateOrganizationInput,
): Promise<OrganizationFormState> {
  const parsed = createOrganizationRequestSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: NonNullable<OrganizationFormState["fieldErrors"]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if ((key === "name" || key === "slug") && !fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, fieldErrors };
  }

  let orgId: string;
  try {
    orgId = (await createOrganizationRequest(parsed.data)).id;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === "ORGANIZATION_SLUG_TAKEN") {
      return { ok: false, fieldErrors: { slug: "That URL name is already taken" } };
    }
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") {
      redirect("/sign-in");
    }
    return {
      ok: false,
      formError: `We could not create the organization. Please try again.${reference(error)}`,
    };
  }

  await rememberOrganization(orgId);
  redirect("/app");
}

/**
 * Server Action: switches organization. Membership is re-checked through the API (404 for
 * non-members, D-025) before the cookie is written, though the cookie alone grants nothing.
 */
export async function selectOrganization(orgId: string): Promise<SelectOrganizationState> {
  try {
    await getOrganization(orgId);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
      return { ok: false, error: "You are not a member of that organization." };
    }
    if (error instanceof ApiError) {
      return { ok: false, error: `Could not switch organization.${reference(error)}` };
    }
    throw error;
  }
  await rememberOrganization(orgId);
  refresh();
  return { ok: true };
}
