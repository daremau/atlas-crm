import { z } from "zod";
import { createDealRequestSchema, currencySchema, moneyAmountSchema } from "@atlas/contracts";
import type { Deal, UpdateDealRequest } from "@atlas/contracts";
import { cleanMoneyInput } from "./money";

const field = createDealRequestSchema.shape;

const optionalUuid = (message: string) =>
  z.union([z.literal("").transform(() => null), z.uuid({ error: message })]);

/**
 * Form schema for create and edit: the contract's own field rules (so the messages match what the
 * API would say). The pickers hold ids (`""` means none). The amount is kept as text: what the
 * user typed is cleaned (grouping commas) and validated by the contract's `moneyAmountSchema`;
 * a blank amount means zero. It is never turned into a number (D-053).
 */
export const dealFormSchema = z.object({
  name: field.name,
  description: field.description,
  value: z
    .string()
    .transform((text) => cleanMoneyInput(text))
    .transform((text) => (text === "" ? "0" : text))
    .pipe(moneyAmountSchema),
  currency: currencySchema,
  expectedCloseDate: field.expectedCloseDate,
  companyId: optionalUuid("Choose a valid company"),
  primaryContactId: optionalUuid("Choose a valid contact"),
  ownerId: optionalUuid("Choose a valid owner"),
  pipelineId: z.uuid({ error: "Choose a pipeline" }),
  stageId: z.uuid({ error: "Choose a stage" }),
});

export type DealFormInput = z.input<typeof dealFormSchema>;
export type DealFormOutput = z.output<typeof dealFormSchema>;

export const FORM_FIELDS = [
  "name",
  "value",
  "currency",
  "pipelineId",
  "stageId",
  "companyId",
  "primaryContactId",
  "ownerId",
  "expectedCloseDate",
  "description",
] as const;
export type DealFormField = (typeof FORM_FIELDS)[number];

export function isFormField(value: unknown): value is DealFormField {
  return FORM_FIELDS.some((candidate) => candidate === value);
}

/** Text inputs are never `null`; an empty string stands for "not set". */
export interface DealFormValues {
  name: string;
  description: string;
  value: string;
  currency: string;
  expectedCloseDate: string;
  companyId: string;
  primaryContactId: string;
  ownerId: string;
  pipelineId: string;
  stageId: string;
}

export function dealToFormValues(
  deal: Deal | undefined,
  defaults: Partial<DealFormValues> & Pick<DealFormValues, "currency">,
): DealFormValues {
  if (deal === undefined) {
    return {
      name: "",
      description: "",
      value: "",
      expectedCloseDate: "",
      companyId: "",
      primaryContactId: "",
      ownerId: "",
      pipelineId: "",
      stageId: "",
      ...defaults,
    };
  }
  return {
    name: deal.name,
    description: deal.description ?? "",
    value: deal.value,
    currency: deal.currency,
    expectedCloseDate: deal.expectedCloseDate ?? "",
    companyId: deal.companyId ?? "",
    primaryContactId: deal.primaryContactId ?? "",
    ownerId: deal.ownerId ?? "",
    pipelineId: deal.pipelineId,
    stageId: deal.stageId,
  };
}

/**
 * Only the fields whose validated value differs from the loaded deal, so an edit never overwrites
 * a field the user did not touch (D-044). The pipeline and stage are never sent (D-052). Empty
 * means nothing to save.
 */
export function changedFields(
  deal: Deal,
  next: DealFormOutput,
): Omit<UpdateDealRequest, "expectedVersion"> {
  const changes: Omit<UpdateDealRequest, "expectedVersion"> = {};
  if (next.name !== deal.name) changes.name = next.name;
  if ((next.description ?? null) !== deal.description)
    changes.description = next.description ?? null;
  if (next.value !== deal.value) changes.value = next.value;
  if (next.currency !== deal.currency) changes.currency = next.currency;
  if ((next.expectedCloseDate ?? null) !== deal.expectedCloseDate) {
    changes.expectedCloseDate = next.expectedCloseDate ?? null;
  }
  if (next.companyId !== deal.companyId) changes.companyId = next.companyId;
  if (next.primaryContactId !== deal.primaryContactId) {
    changes.primaryContactId = next.primaryContactId;
  }
  if (next.ownerId !== deal.ownerId) changes.ownerId = next.ownerId;
  return changes;
}
