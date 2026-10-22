import type { Contact } from "@atlas/contracts";
import { ownerName } from "@/features/shared/owner-name";
import type { ContactFormOutput } from "./schema";

/** The fields the contact edit form can change. */
export const CONTACT_EDIT_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "jobTitle",
  "companyId",
  "ownerId",
  "notes",
] as const;
export type ContactEditField = (typeof CONTACT_EDIT_FIELDS)[number];
export type ContactEditValues = Record<ContactEditField, string>;

export const CONTACT_FIELD_LABELS: Record<ContactEditField, string> = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  jobTitle: "Job title",
  companyId: "Company",
  ownerId: "Owner",
  notes: "Notes",
};

/** A saved contact as form text (`""` means not set). */
export function contactEditValues(contact: Contact): ContactEditValues {
  return {
    firstName: contact.firstName ?? "",
    lastName: contact.lastName ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    jobTitle: contact.jobTitle ?? "",
    companyId: contact.companyId ?? "",
    ownerId: contact.ownerId ?? "",
    notes: contact.notes ?? "",
  };
}

/** The validated form output as form text, comparable with `contactEditValues`. */
export function outputEditValues(output: ContactFormOutput): ContactEditValues {
  return {
    firstName: output.firstName ?? "",
    lastName: output.lastName ?? "",
    email: output.email ?? "",
    phone: output.phone ?? "",
    jobTitle: output.jobTitle ?? "",
    companyId: output.companyId ?? "",
    ownerId: output.ownerId ?? "",
    notes: output.notes ?? "",
  };
}

/** Display text for one field of `values`; owner and company ids become names. */
export function formatContactField(
  field: ContactEditField,
  values: Readonly<ContactEditValues>,
  names: { owners: ReadonlyMap<string, string>; companies: ReadonlyMap<string, string> },
): string {
  const text = values[field];
  if (field === "ownerId") return ownerName(text === "" ? null : text, names.owners);
  if (field === "companyId") {
    return text === "" ? "No company" : (names.companies.get(text) ?? "Unknown company");
  }
  return text === "" ? "Not set" : `"${text}"`;
}
