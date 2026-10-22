"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  archiveCompanyRequestSchema,
  createCompanyRequestSchema,
  updateCompanyRequestSchema,
} from "@atlas/contracts";
import type { Company } from "@atlas/contracts";
import { zodFieldErrors } from "@/features/shared/messages";
import { ApiError } from "@/lib/api/errors";
import {
  createCompanyRequest,
  getCompany,
  setCompanyArchivedRequest,
  updateCompanyRequest,
} from "./api";
import { companyFailure } from "./messages";
import type { CompanyActionState } from "./messages";
import { isFormField } from "./schema";

/**
 * `latest` is set on a save conflict when the current record could be re-read, so the form can
 * offer the field-level review (D-060). Without it the form falls back to "Load latest version".
 */
export type CompanyResult = CompanyActionState & { company?: Company; latest?: Company };

const idSchema = z.uuid();
const ID_ERROR: CompanyResult = { ok: false, formError: "That company could not be found." };

function fromZod(error: z.ZodError): CompanyResult {
  const fieldErrors = zodFieldErrors(error, isFormField);
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return { ok: false, formError: error.issues[0]?.message ?? "Check the details and try again." };
}

function failure(error: unknown, action: Parameters<typeof companyFailure>[1]): CompanyResult {
  if (!(error instanceof ApiError)) throw error;
  if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") redirect("/sign-in");
  const result = companyFailure(error, action);
  // The record moved on: refresh so the page behind the message shows what is current.
  if (result.conflict === true) refresh();
  return result;
}

/** A failed save: on a version conflict also re-read the record for the conflict review. */
async function saveFailure(
  error: unknown,
  orgId: string,
  companyId: string,
): Promise<CompanyResult> {
  const result = failure(error, "save");
  if (result.conflict !== true) return result;
  try {
    return { ...result, latest: await getCompany(orgId, companyId) };
  } catch (reread) {
    if (!(reread instanceof ApiError)) throw reread;
    // Archived and gone, or the API is unreachable: the form offers "Load latest version".
    return result;
  }
}

/** Server Action: validates again (never trust the client), calls the API, then redirects. */
export async function createCompany(orgId: string, input: unknown): Promise<CompanyResult> {
  const id = idSchema.safeParse(orgId);
  const body = createCompanyRequestSchema.safeParse(input);
  if (!id.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let created: Company;
  try {
    created = await createCompanyRequest(id.data, body.data);
  } catch (error) {
    return failure(error, "save");
  }
  redirect(`/app/companies/${created.id}?notice=created`);
}

/** `input` carries `expectedVersion` and only the changed fields. */
export async function updateCompany(
  orgId: string,
  companyId: string,
  input: unknown,
): Promise<CompanyResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, companyId]);
  const body = updateCompanyRequestSchema.safeParse(input);
  if (!ids.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let company: Company;
  try {
    company = await updateCompanyRequest(ids.data[0], ids.data[1], body.data);
  } catch (error) {
    return saveFailure(error, ids.data[0], ids.data[1]);
  }
  refresh();
  return { ok: true, company };
}

export async function setCompanyArchived(
  orgId: string,
  companyId: string,
  archived: boolean,
  expectedVersion: number,
): Promise<CompanyResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, companyId]);
  const body = archiveCompanyRequestSchema.safeParse({ expectedVersion });
  if (!ids.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let company: Company;
  try {
    company = await setCompanyArchivedRequest(ids.data[0], ids.data[1], archived, body.data);
  } catch (error) {
    return failure(error, archived ? "archive" : "unarchive");
  }
  refresh();
  return { ok: true, company };
}

/** Re-fetches the company for "Load latest version" after a conflict. */
export async function loadLatestCompany(orgId: string, companyId: string): Promise<CompanyResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, companyId]);
  if (!ids.success) return ID_ERROR;
  try {
    const company = await getCompany(ids.data[0], ids.data[1]);
    refresh();
    return { ok: true, company };
  } catch (error) {
    return failure(error, "load");
  }
}
