"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  archiveContactRequestSchema,
  createContactRequestSchema,
  updateContactRequestSchema,
} from "@atlas/contracts";
import type { Contact } from "@atlas/contracts";
import { zodFieldErrors } from "@/features/shared/messages";
import { ApiError } from "@/lib/api/errors";
import {
  createContactRequest,
  getContact,
  setContactArchivedRequest,
  updateContactRequest,
} from "./api";
import { contactFailure } from "./messages";
import type { ContactActionState } from "./messages";
import { isFormField } from "./schema";

/**
 * `latest` is set on a save conflict when the current record could be re-read, so the form can
 * offer the field-level review (D-060). Without it the form falls back to "Load latest version".
 */
export type ContactResult = ContactActionState & { contact?: Contact; latest?: Contact };

const idSchema = z.uuid();
const ID_ERROR: ContactResult = { ok: false, formError: "That contact could not be found." };

function fromZod(error: z.ZodError): ContactResult {
  const fieldErrors = zodFieldErrors(error, isFormField);
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return { ok: false, formError: error.issues[0]?.message ?? "Check the details and try again." };
}

function failure(error: unknown, action: Parameters<typeof contactFailure>[1]): ContactResult {
  if (!(error instanceof ApiError)) throw error;
  if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") redirect("/sign-in");
  const result = contactFailure(error, action);
  // The record moved on: refresh so the page behind the message shows what is current.
  if (result.conflict === true) refresh();
  return result;
}

/** A failed save: on a version conflict also re-read the record for the conflict review. */
async function saveFailure(
  error: unknown,
  orgId: string,
  contactId: string,
): Promise<ContactResult> {
  const result = failure(error, "save");
  if (result.conflict !== true) return result;
  try {
    return { ...result, latest: await getContact(orgId, contactId) };
  } catch (reread) {
    if (!(reread instanceof ApiError)) throw reread;
    // Archived and gone, or the API is unreachable: the form offers "Load latest version".
    return result;
  }
}

/** Server Action: validates again (never trust the client), calls the API, then redirects. */
export async function createContact(orgId: string, input: unknown): Promise<ContactResult> {
  const id = idSchema.safeParse(orgId);
  const body = createContactRequestSchema.safeParse(input);
  if (!id.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let created: Contact;
  try {
    created = await createContactRequest(id.data, body.data);
  } catch (error) {
    return failure(error, "save");
  }
  redirect(`/app/contacts/${created.id}?notice=created`);
}

/** `input` carries `expectedVersion` and only the changed fields. */
export async function updateContact(
  orgId: string,
  contactId: string,
  input: unknown,
): Promise<ContactResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, contactId]);
  const body = updateContactRequestSchema.safeParse(input);
  if (!ids.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let contact: Contact;
  try {
    contact = await updateContactRequest(ids.data[0], ids.data[1], body.data);
  } catch (error) {
    return saveFailure(error, ids.data[0], ids.data[1]);
  }
  refresh();
  return { ok: true, contact };
}

export async function setContactArchived(
  orgId: string,
  contactId: string,
  archived: boolean,
  expectedVersion: number,
): Promise<ContactResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, contactId]);
  const body = archiveContactRequestSchema.safeParse({ expectedVersion });
  if (!ids.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let contact: Contact;
  try {
    contact = await setContactArchivedRequest(ids.data[0], ids.data[1], archived, body.data);
  } catch (error) {
    return failure(error, archived ? "archive" : "unarchive");
  }
  refresh();
  return { ok: true, contact };
}

/** Re-fetches the contact for "Load latest version" after a conflict. */
export async function loadLatestContact(orgId: string, contactId: string): Promise<ContactResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, contactId]);
  if (!ids.success) return ID_ERROR;
  try {
    const contact = await getContact(ids.data[0], ids.data[1]);
    refresh();
    return { ok: true, contact };
  } catch (error) {
    return failure(error, "load");
  }
}
