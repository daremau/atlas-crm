"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { Deal, Member, Pipeline } from "@atlas/contracts";
import { ConflictNotice } from "@/components/conflict-notice";
import { ConflictReview } from "@/components/conflict-review";
import { FormError, SelectField, TextAreaField, TextField } from "@/components/form-parts";
import { OwnerSelect } from "@/components/owner-select";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CompanyCombobox } from "@/features/companies/company-combobox";
import type { CompanyOption } from "@/features/companies/search";
import { ContactCombobox } from "@/features/contacts/contact-combobox";
import type { ContactOption } from "@/features/contacts/search";
import { conflictItems, mergeOnConflict } from "@/features/shared/conflict";
import { createDeal, loadLatestDeal, updateDeal } from "./actions";
import type { DealResult } from "./actions";
import {
  DEAL_EDIT_FIELDS,
  DEAL_FIELD_LABELS,
  dealEditValues,
  formatDealField,
  outputEditValues,
} from "./conflict";
import type { DealEditValues } from "./conflict";
import { CURRENCY_OPTIONS, DEFAULT_CURRENCY } from "./money";
import { changedFields, dealFormSchema, dealToFormValues, isFormField } from "./schema";
import type { DealFormInput, DealFormOutput } from "./schema";
import { firstOpenStageId } from "./stages";

interface CreateProps {
  mode: "create";
  deal?: undefined;
  onDone?: undefined;
  /** The default pipeline first. */
  pipelines: Pipeline[];
  /** Preselected from `?companyId=` / `?contactId=` (the "Add deal" links). */
  initialCompany: CompanyOption | null;
  initialContact: ContactOption | null;
}
interface EditProps {
  mode: "edit";
  deal: Deal;
  /** Called after a successful save. */
  onDone: (deal: Deal) => void;
  pipelines?: undefined;
  initialCompany?: undefined;
  initialContact?: undefined;
}

type DealFormProps = (CreateProps | EditProps) & {
  orgId: string;
  members: Member[];
  currentUserId: string;
  /** `deals.write.all`: may assign the deal to anyone. Otherwise the owner is fixed to the caller. */
  canChooseOwner: boolean;
  onCancel?: () => void;
  cancelHref?: string;
  /** Called with a short status sentence for the polite live region. */
  announce?: (message: string) => void;
};

function companyOf(deal: Deal | undefined): CompanyOption | null {
  return deal?.company ?? null;
}

function contactOf(deal: Deal | undefined): ContactOption | null {
  const linked = deal?.primaryContact;
  if (linked === undefined || linked === null) return null;
  return { id: linked.id, fullName: linked.fullName, email: null, companyName: null };
}

/** What the conflict review compares: the version the user opened, the latest, and their edits. */
interface Review {
  base: Deal;
  latest: Deal;
  mine: DealEditValues;
}

/**
 * Create / edit form. Edits send only the changed fields plus `expectedVersion`. On a version
 * conflict the user's input stays on screen and nothing is overwritten (D-044); "Load latest
 * version" is an explicit reset. The pipeline and stage can be chosen on create only (D-052).
 */
export function DealForm(props: DealFormProps) {
  const { orgId, members, currentUserId, canChooseOwner, onCancel, cancelHref, announce } = props;
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const [conflict, setConflict] = useState(false);
  // Set when the latest record could be re-read: the field-level review (D-060).
  const [review, setReview] = useState<Review | null>(null);
  const [conflictCount, setConflictCount] = useState(0);
  // The version the user is editing: the loaded record, or the one fetched by "Load latest".
  const [base, setBase] = useState<Deal | undefined>(props.deal);
  // What the pickers show; the form values are just their ids.
  const [company, setCompany] = useState<CompanyOption | null>(
    props.mode === "create" ? props.initialCompany : companyOf(props.deal),
  );
  const [contact, setContact] = useState<ContactOption | null>(
    props.mode === "create" ? props.initialContact : contactOf(props.deal),
  );
  // With a company chosen the contact search starts inside it; this turns that off.
  const [allCompanies, setAllCompanies] = useState(false);

  const pipelines = props.mode === "create" ? props.pipelines : [];
  const firstPipeline = pipelines[0];

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    control,
    formState: { errors },
  } = useForm<DealFormInput, unknown, DealFormOutput>({
    resolver: zodResolver(dealFormSchema),
    defaultValues: dealToFormValues(props.deal, {
      currency: DEFAULT_CURRENCY,
      ownerId: currentUserId,
      companyId: props.initialCompany?.id ?? "",
      primaryContactId: props.initialContact?.id ?? "",
      pipelineId: firstPipeline?.id ?? "",
      stageId: firstOpenStageId(firstPipeline),
    }),
  });

  const pipelineField = register("pipelineId");
  const pipelineIdValue = useWatch({ control, name: "pipelineId" });
  const selectedPipeline = pipelines.find((item) => item.id === pipelineIdValue);

  function apply(result: DealResult, mine?: DealEditValues) {
    if (result.ok) return;
    setConflict(result.conflict === true);
    if (result.conflict === true) {
      setConflictCount((count) => count + 1);
      setReview(
        base !== undefined && result.latest !== undefined && mine !== undefined
          ? { base, latest: result.latest, mine }
          : null,
      );
    }
    setFormError(result.formError);
    const pickers: Record<string, string> = {
      companyId: "deal-company",
      primaryContactId: "deal-contact",
    };
    let focused = false;
    for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
      if (!isFormField(name)) continue;
      const pickerId = pickers[name];
      setError(name, { message }, { shouldFocus: !focused && pickerId === undefined });
      // The pickers are not registered inputs, so move focus to them by hand.
      if (!focused && pickerId !== undefined) document.getElementById(pickerId)?.focus();
      focused = true;
    }
  }

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined);
    setConflict(false);
    setReview(null);
    if (base === undefined) {
      startTransition(async () => {
        // On success the action redirects to the new deal and never returns.
        apply(await createDeal(orgId, values));
      });
      return;
    }
    const changes = changedFields(base, values);
    if (Object.keys(changes).length === 0) {
      setFormError("You haven't changed anything yet.");
      return;
    }
    const current = base;
    startTransition(async () => {
      const result = await updateDeal(orgId, current.id, {
        expectedVersion: current.version,
        ...changes,
      });
      if (result.ok && result.deal !== undefined) {
        props.onDone?.(result.deal);
        return;
      }
      apply(result, outputEditValues(values));
    });
  });

  function loadLatest() {
    if (base === undefined) return;
    const current = base;
    startTransition(async () => {
      const result = await loadLatestDeal(orgId, current.id);
      if (result.ok && result.deal !== undefined) {
        setBase(result.deal);
        setCompany(companyOf(result.deal));
        setContact(contactOf(result.deal));
        reset(dealToFormValues(result.deal, { currency: DEFAULT_CURRENCY }));
        setConflict(false);
        setReview(null);
        setFormError(undefined);
        announce?.("Loaded the latest version. Your edits were replaced.");
      } else {
        apply(result);
      }
    });
  }

  // Names for the review text; ids are never shown.
  const reviewItems = useMemo(() => {
    if (review === null) return [];
    const owners = new Map(members.map((member) => [member.userId, member.displayName]));
    const companies = new Map<string, string>();
    for (const option of [review.base.company, review.latest.company, company]) {
      if (option !== null) companies.set(option.id, option.name);
    }
    const contacts = new Map<string, string>();
    for (const linked of [review.base.primaryContact, review.latest.primaryContact]) {
      if (linked !== null) contacts.set(linked.id, linked.fullName);
    }
    if (contact !== null) contacts.set(contact.id, contact.fullName);
    const latestValues = dealEditValues(review.latest);
    const merge = mergeOnConflict(
      DEAL_EDIT_FIELDS,
      dealEditValues(review.base),
      latestValues,
      review.mine,
    );
    return conflictItems(
      DEAL_EDIT_FIELDS,
      merge,
      latestValues,
      review.mine,
      DEAL_FIELD_LABELS,
      (field, values) => formatDealField(field, values, { owners, companies, contacts }),
    );
  }, [review, members, company, contact]);

  /** Puts the user's edits on top of the latest version in the form. Does not save. */
  function applyMine() {
    if (review === null) return;
    const { base: opened, latest, mine } = review;
    const merge = mergeOnConflict(
      DEAL_EDIT_FIELDS,
      dealEditValues(opened),
      dealEditValues(latest),
      mine,
    );
    setBase(latest);
    reset({ ...dealToFormValues(latest, { currency: DEFAULT_CURRENCY }), ...merge.values });
    // A picker shows the latest option where the merge took their value; otherwise it is mine.
    if (merge.values.companyId === (latest.companyId ?? "")) setCompany(companyOf(latest));
    if (merge.values.primaryContactId === (latest.primaryContactId ?? "")) {
      setContact(contactOf(latest));
    }
    setConflict(false);
    setReview(null);
    setFormError(undefined);
    announce?.("Your changes are on top of the latest version. Review them, then save.");
  }

  const submitLabel = props.mode === "create" ? "Create deal" : "Save changes";
  const companyError = errors.companyId;
  const contactError = errors.primaryContactId;
  const savedCurrency = props.deal?.currency;
  const currencies: readonly string[] =
    savedCurrency !== undefined && !CURRENCY_OPTIONS.some((code) => code === savedCurrency)
      ? [savedCurrency, ...CURRENCY_OPTIONS]
      : CURRENCY_OPTIONS;

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
      <TextField
        id="deal-name"
        label="Name"
        autoComplete="off"
        error={errors.name}
        className="h-10"
        {...register("name")}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          id="deal-value"
          label="Value"
          inputMode="decimal"
          autoComplete="off"
          placeholder="1250.50"
          error={errors.value}
          className="h-10"
          {...register("value")}
        />
        <SelectField
          id="deal-currency"
          label="Currency"
          error={errors.currency}
          {...register("currency")}
        >
          {currencies.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </SelectField>

        {props.mode === "create" ? (
          <>
            <SelectField
              id="deal-pipeline"
              label="Pipeline"
              error={errors.pipelineId}
              {...pipelineField}
              onChange={(event) => {
                void pipelineField.onChange(event);
                // A stage belongs to one pipeline: start the new pipeline at its first open stage.
                setValue(
                  "stageId",
                  firstOpenStageId(pipelines.find((item) => item.id === event.target.value)),
                );
              }}
            >
              {pipelines.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="deal-stage"
              label="Initial stage"
              error={errors.stageId}
              {...register("stageId")}
            >
              {selectedPipeline?.stages.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.name}
                </option>
              ))}
            </SelectField>
          </>
        ) : null}

        <Field data-invalid={companyError ? true : undefined} className="min-w-0">
          <FieldLabel htmlFor="deal-company">Company</FieldLabel>
          <CompanyCombobox
            id="deal-company"
            orgId={orgId}
            value={company}
            noneLabel="No company"
            invalid={companyError !== undefined}
            describedBy={companyError ? "deal-company-error" : undefined}
            onChange={(next) => {
              setCompany(next);
              setAllCompanies(false);
              setValue("companyId", next?.id ?? "", { shouldDirty: true });
            }}
          />
          {companyError ? (
            <FieldError id="deal-company-error">{companyError.message}</FieldError>
          ) : null}
        </Field>

        <Field data-invalid={contactError ? true : undefined} className="min-w-0">
          <FieldLabel htmlFor="deal-contact">Primary contact</FieldLabel>
          <ContactCombobox
            id="deal-contact"
            orgId={orgId}
            value={contact}
            companyId={company !== null && !allCompanies ? company.id : undefined}
            noneLabel="No contact"
            invalid={contactError !== undefined}
            describedBy={contactError ? "deal-contact-error" : undefined}
            onChange={(next) => {
              setContact(next);
              setValue("primaryContactId", next?.id ?? "", { shouldDirty: true });
            }}
          />
          {company === null ? null : (
            <div className="flex min-h-10 items-center gap-2 text-sm">
              <input
                id="deal-contact-any-company"
                type="checkbox"
                checked={allCompanies}
                onChange={(event) => {
                  setAllCompanies(event.target.checked);
                }}
                className="size-4"
              />
              <Label htmlFor="deal-contact-any-company" className="font-normal">
                Search contacts at any company
              </Label>
            </div>
          )}
          {contactError ? (
            <FieldError id="deal-contact-error">{contactError.message}</FieldError>
          ) : null}
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {canChooseOwner ? (
          <OwnerSelect
            id="deal-owner"
            members={members}
            currentUserId={currentUserId}
            currentOwnerId={props.deal?.ownerId ?? null}
            error={errors.ownerId}
            {...register("ownerId")}
          />
        ) : (
          <Field>
            <FieldLabel htmlFor="deal-owner">Owner</FieldLabel>
            {/* Not registered: the form value stays the caller's id and the API enforces it too. */}
            <NativeSelect
              id="deal-owner"
              disabled
              aria-describedby="deal-owner-hint"
              value={currentUserId}
            >
              <option value={currentUserId}>Me</option>
            </NativeSelect>
            <p id="deal-owner-hint" className="text-xs text-muted-foreground">
              Your deals are assigned to you. Only a manager can give a deal to someone else.
            </p>
          </Field>
        )}
        <TextField
          id="deal-close-date"
          label="Expected close date"
          type="date"
          error={errors.expectedCloseDate}
          className="h-10"
          {...register("expectedCloseDate")}
        />
      </div>

      <TextAreaField
        id="deal-description"
        label="Description"
        rows={4}
        error={errors.description}
        {...register("description")}
      />

      {props.mode === "edit" ? (
        <p className="text-sm text-muted-foreground">Stage changes come from the pipeline board.</p>
      ) : null}

      <FormError message={review === null ? formError : undefined} />
      {conflict && review !== null ? (
        <ConflictReview
          entity="deal"
          items={reviewItems}
          pending={pending}
          sequence={conflictCount}
          onApply={applyMine}
          onDiscard={loadLatest}
        />
      ) : null}
      {conflict && review === null ? (
        <ConflictNotice pending={pending} onLoadLatest={loadLatest} />
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel !== undefined ? (
          <Button type="button" variant="outline" size="lg" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        {cancelHref !== undefined ? (
          <Link
            href={cancelHref}
            className="inline-flex h-9 items-center justify-center rounded-lg border border-border px-2.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Cancel
          </Link>
        ) : null}
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
