import "server-only";
import { contactPageSchema, contactSchema } from "@atlas/contracts";
import type {
  ArchiveContactRequest,
  Contact,
  CreateContactRequest,
  UpdateContactRequest,
} from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";
import { toApiQuery } from "./list-params";
import type { ContactListParams } from "./list-params";

const contactsPath = (orgId: string) =>
  `/api/v1/organizations/${encodeURIComponent(orgId)}/contacts`;

export async function listContacts(orgId: string, params: ContactListParams, userId: string) {
  const query = toApiQuery(params, userId);
  return apiFetch(`${contactsPath(orgId)}?${query.toString()}`, { schema: contactPageSchema });
}

/** The first `limit` active contacts of one company, by name (company detail page). */
export async function listCompanyContacts(orgId: string, companyId: string, limit: number) {
  const query = new URLSearchParams({
    companyId,
    limit: String(limit),
    sort: "name",
    archived: "active",
  });
  return apiFetch(`${contactsPath(orgId)}?${query.toString()}`, { schema: contactPageSchema });
}

export async function getContact(orgId: string, contactId: string): Promise<Contact> {
  return apiFetch(`${contactsPath(orgId)}/${encodeURIComponent(contactId)}`, {
    schema: contactSchema,
  });
}

export async function createContactRequest(
  orgId: string,
  body: CreateContactRequest,
): Promise<Contact> {
  return apiFetch(contactsPath(orgId), { method: "POST", body, schema: contactSchema });
}

export async function updateContactRequest(
  orgId: string,
  contactId: string,
  body: UpdateContactRequest,
): Promise<Contact> {
  return apiFetch(`${contactsPath(orgId)}/${encodeURIComponent(contactId)}`, {
    method: "PATCH",
    body,
    schema: contactSchema,
  });
}

export async function setContactArchivedRequest(
  orgId: string,
  contactId: string,
  archived: boolean,
  body: ArchiveContactRequest,
): Promise<Contact> {
  return apiFetch(
    `${contactsPath(orgId)}/${encodeURIComponent(contactId)}/${archived ? "archive" : "unarchive"}`,
    { method: "POST", body, schema: contactSchema },
  );
}

/**
 * The first `limit` active contacts matching `q` (name or email), optionally of one company, by
 * name (contact combobox, D-049).
 */
export async function searchContacts(
  orgId: string,
  filter: { q: string; companyId: string | undefined },
  limit: number,
) {
  const query = new URLSearchParams({ limit: String(limit), sort: "name", archived: "active" });
  if (filter.q !== "") query.set("q", filter.q);
  if (filter.companyId !== undefined) query.set("companyId", filter.companyId);
  return apiFetch(`${contactsPath(orgId)}?${query.toString()}`, { schema: contactPageSchema });
}
