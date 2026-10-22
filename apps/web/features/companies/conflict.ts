import type { Company } from "@atlas/contracts";
import { ownerName } from "@/features/shared/owner-name";
import type { CompanyFormOutput } from "./schema";

/** The fields the company edit form can change. */
export const COMPANY_EDIT_FIELDS = [
  "name",
  "domain",
  "website",
  "phone",
  "industry",
  "ownerId",
  "description",
] as const;
export type CompanyEditField = (typeof COMPANY_EDIT_FIELDS)[number];
export type CompanyEditValues = Record<CompanyEditField, string>;

export const COMPANY_FIELD_LABELS: Record<CompanyEditField, string> = {
  name: "Name",
  domain: "Domain",
  website: "Website",
  phone: "Phone",
  industry: "Industry",
  ownerId: "Owner",
  description: "Description",
};

/** A saved company as form text (`""` means not set). */
export function companyEditValues(company: Company): CompanyEditValues {
  return {
    name: company.name,
    domain: company.domain ?? "",
    website: company.website ?? "",
    phone: company.phone ?? "",
    industry: company.industry ?? "",
    ownerId: company.ownerId ?? "",
    description: company.description ?? "",
  };
}

/** The validated form output as form text, comparable with `companyEditValues`. */
export function outputEditValues(output: CompanyFormOutput): CompanyEditValues {
  return {
    name: output.name,
    domain: output.domain ?? "",
    website: output.website ?? "",
    phone: output.phone ?? "",
    industry: output.industry ?? "",
    ownerId: output.ownerId ?? "",
    description: output.description ?? "",
  };
}

/** Display text for one field of `values`; the owner id becomes a name. */
export function formatCompanyField(
  field: CompanyEditField,
  values: Readonly<CompanyEditValues>,
  owners: ReadonlyMap<string, string>,
): string {
  const text = values[field];
  if (field === "ownerId") return ownerName(text === "" ? null : text, owners);
  return text === "" ? "Not set" : `"${text}"`;
}
