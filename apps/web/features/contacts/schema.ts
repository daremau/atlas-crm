import { z } from "zod";
import { createContactRequestSchema } from "@atlas/contracts";
import type { Contact, UpdateContactRequest } from "@atlas/contracts";

const field = createContactRequestSchema.shape;

/**
 * Form schema for create and edit: the contract's own field rules (so the messages match what the
 * API would say). The company and owner are select values (`""` means none). It cannot be derived
 * with `.omit()` because the contract body carries a refinement; the rule is repeated here.
 */
export const contactFormSchema = z
  .object({
    firstName: field.firstName,
    lastName: field.lastName,
    email: field.email,
    phone: field.phone,
    jobTitle: field.jobTitle,
    notes: field.notes,
    companyId: z.union([
      z.literal("").transform(() => null),
      z.uuid({ error: "Choose a valid company" }),
    ]),
    ownerId: z.union([
      z.literal("").transform(() => null),
      z.uuid({ error: "Choose a valid owner" }),
    ]),
  })
  .refine((body) => (body.firstName ?? null) !== null || (body.lastName ?? null) !== null, {
    message: "Enter a first or last name",
    path: ["firstName"],
  });

export type ContactFormInput = z.input<typeof contactFormSchema>;
export type ContactFormOutput = z.output<typeof contactFormSchema>;

export const FORM_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "jobTitle",
  "companyId",
  "ownerId",
  "notes",
] as const;
export type ContactFormField = (typeof FORM_FIELDS)[number];

export function isFormField(value: unknown): value is ContactFormField {
  return FORM_FIELDS.some((candidate) => candidate === value);
}

/** Text inputs are never `null`; an empty string stands for "not set". */
export interface ContactFormValues {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  jobTitle: string;
  companyId: string;
  ownerId: string;
  notes: string;
}

export function contactToFormValues(
  contact: Contact | undefined,
  defaults: { ownerId?: string; companyId?: string } = {},
): ContactFormValues {
  return {
    firstName: contact?.firstName ?? "",
    lastName: contact?.lastName ?? "",
    email: contact?.email ?? "",
    phone: contact?.phone ?? "",
    jobTitle: contact?.jobTitle ?? "",
    companyId: contact === undefined ? (defaults.companyId ?? "") : (contact.companyId ?? ""),
    ownerId: contact === undefined ? (defaults.ownerId ?? "") : (contact.ownerId ?? ""),
    notes: contact?.notes ?? "",
  };
}

/**
 * Only the fields whose validated value differs from the loaded contact, so an edit never
 * overwrites a field the user did not touch (D-044). Empty means nothing to save.
 */
export function changedFields(
  contact: Contact,
  next: ContactFormOutput,
): Omit<UpdateContactRequest, "expectedVersion"> {
  const changes: Omit<UpdateContactRequest, "expectedVersion"> = {};
  if ((next.firstName ?? null) !== contact.firstName) changes.firstName = next.firstName ?? null;
  if ((next.lastName ?? null) !== contact.lastName) changes.lastName = next.lastName ?? null;
  if ((next.email ?? null) !== contact.email) changes.email = next.email ?? null;
  if ((next.phone ?? null) !== contact.phone) changes.phone = next.phone ?? null;
  if ((next.jobTitle ?? null) !== contact.jobTitle) changes.jobTitle = next.jobTitle ?? null;
  if ((next.notes ?? null) !== contact.notes) changes.notes = next.notes ?? null;
  if (next.companyId !== contact.companyId) changes.companyId = next.companyId;
  if (next.ownerId !== contact.ownerId) changes.ownerId = next.ownerId;
  return changes;
}
