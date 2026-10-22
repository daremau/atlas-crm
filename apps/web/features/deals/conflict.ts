import type { Deal } from "@atlas/contracts";
import { ownerName } from "@/features/shared/owner-name";
import { formatCloseDate } from "./deal-row";
import { formatMoney } from "./money";
import type { DealFormOutput } from "./schema";

/** The fields the deal edit form can change (the stage and pipeline move elsewhere, D-052). */
export const DEAL_EDIT_FIELDS = [
  "name",
  "value",
  "currency",
  "companyId",
  "primaryContactId",
  "ownerId",
  "expectedCloseDate",
  "description",
] as const;
export type DealEditField = (typeof DEAL_EDIT_FIELDS)[number];
export type DealEditValues = Record<DealEditField, string>;

export const DEAL_FIELD_LABELS: Record<DealEditField, string> = {
  name: "Name",
  value: "Value",
  currency: "Currency",
  companyId: "Company",
  primaryContactId: "Primary contact",
  ownerId: "Owner",
  expectedCloseDate: "Expected close date",
  description: "Description",
};

/** A saved deal as form text (`""` means not set). */
export function dealEditValues(deal: Deal): DealEditValues {
  return {
    name: deal.name,
    value: deal.value,
    currency: deal.currency,
    companyId: deal.companyId ?? "",
    primaryContactId: deal.primaryContactId ?? "",
    ownerId: deal.ownerId ?? "",
    expectedCloseDate: deal.expectedCloseDate ?? "",
    description: deal.description ?? "",
  };
}

/** The validated form output as form text, comparable with `dealEditValues`. */
export function outputEditValues(output: DealFormOutput): DealEditValues {
  return {
    name: output.name,
    value: output.value,
    currency: output.currency,
    companyId: output.companyId ?? "",
    primaryContactId: output.primaryContactId ?? "",
    ownerId: output.ownerId ?? "",
    expectedCloseDate: output.expectedCloseDate ?? "",
    description: output.description ?? "",
  };
}

/** Names for the ids the review shows; ids themselves are never rendered. */
export interface DealNames {
  owners: ReadonlyMap<string, string>;
  companies: ReadonlyMap<string, string>;
  contacts: ReadonlyMap<string, string>;
}

const NOT_SET = "Not set";

/** Display text for one field of `values`; money uses the currency of the same record. */
export function formatDealField(
  field: DealEditField,
  values: Readonly<DealEditValues>,
  names: DealNames,
): string {
  const text = values[field];
  switch (field) {
    case "value":
      return formatMoney(text, values.currency);
    case "companyId":
      return text === "" ? "No company" : (names.companies.get(text) ?? "Unknown company");
    case "primaryContactId":
      return text === "" ? "No contact" : (names.contacts.get(text) ?? "Unknown contact");
    case "ownerId":
      return ownerName(text === "" ? null : text, names.owners);
    case "expectedCloseDate":
      return text === "" ? NOT_SET : formatCloseDate(text);
    case "name":
    case "currency":
    case "description":
      return text === "" ? NOT_SET : `"${text}"`;
  }
}
