import type { CreateOrganizationRequest } from "@atlas/contracts";

/** Form values for the create-organization form (the contract schema is the validator). */
export type CreateOrganizationInput = CreateOrganizationRequest;

export interface OrganizationFormState {
  ok: false;
  formError?: string;
  fieldErrors?: Partial<Record<"name" | "slug", string>>;
}

export interface SelectOrganizationState {
  ok: boolean;
  error?: string;
}
