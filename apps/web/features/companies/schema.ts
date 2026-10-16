import { z } from "zod";
import { createCompanyRequestSchema } from "@atlas/contracts";
import type { Company, UpdateCompanyRequest } from "@atlas/contracts";

/**
 * Form schema for create and edit: the contract's own field rules (so the messages match what the
 * API would say), with the owner as a select value (`""` means unassigned). Output equals the
 * contract's create body.
 */
export const companyFormSchema = createCompanyRequestSchema.omit({ ownerId: true }).extend({
  ownerId: z.union([
    z.literal("").transform(() => null),
    z.uuid({ error: "Choose a valid owner" }),
  ]),
});

export type CompanyFormInput = z.input<typeof companyFormSchema>;
export type CompanyFormOutput = z.output<typeof companyFormSchema>;

export const FORM_FIELDS = [
  "name",
  "domain",
  "website",
  "phone",
  "industry",
  "description",
  "ownerId",
] as const;
export type CompanyFormField = (typeof FORM_FIELDS)[number];

export function isFormField(value: unknown): value is CompanyFormField {
  return FORM_FIELDS.some((field) => field === value);
}

/** Text inputs are never `null`; an empty string stands for "not set". */
export interface CompanyFormValues {
  name: string;
  domain: string;
  website: string;
  phone: string;
  industry: string;
  description: string;
  ownerId: string;
}

export function companyToFormValues(company: Company | undefined, ownerId = ""): CompanyFormValues {
  return {
    name: company?.name ?? "",
    domain: company?.domain ?? "",
    website: company?.website ?? "",
    phone: company?.phone ?? "",
    industry: company?.industry ?? "",
    description: company?.description ?? "",
    ownerId: company === undefined ? ownerId : (company.ownerId ?? ""),
  };
}

/**
 * Only the fields whose validated value differs from the loaded company, so an edit never
 * overwrites a field the user did not touch (D-044). Empty means nothing to save.
 */
export function changedFields(
  company: Company,
  next: CompanyFormOutput,
): Omit<UpdateCompanyRequest, "expectedVersion"> {
  const changes: Omit<UpdateCompanyRequest, "expectedVersion"> = {};
  if (next.name !== company.name) changes.name = next.name;
  if ((next.domain ?? null) !== company.domain) changes.domain = next.domain ?? null;
  if ((next.website ?? null) !== company.website) changes.website = next.website ?? null;
  if ((next.phone ?? null) !== company.phone) changes.phone = next.phone ?? null;
  if ((next.industry ?? null) !== company.industry) changes.industry = next.industry ?? null;
  if ((next.description ?? null) !== company.description) {
    changes.description = next.description ?? null;
  }
  if (next.ownerId !== company.ownerId) changes.ownerId = next.ownerId;
  return changes;
}
