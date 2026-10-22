"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { Company, Member } from "@atlas/contracts";
import { FormError, TextAreaField, TextField } from "@/components/form-parts";
import { ConflictNotice } from "@/components/conflict-notice";
import { ConflictReview } from "@/components/conflict-review";
import { OwnerSelect } from "@/components/owner-select";
import { Button } from "@/components/ui/button";
import { conflictItems, mergeOnConflict } from "@/features/shared/conflict";
import { createCompany, loadLatestCompany, updateCompany } from "./actions";
import type { CompanyResult } from "./actions";
import {
  COMPANY_EDIT_FIELDS,
  COMPANY_FIELD_LABELS,
  companyEditValues,
  formatCompanyField,
  outputEditValues,
} from "./conflict";
import type { CompanyEditValues } from "./conflict";
import { changedFields, companyFormSchema, companyToFormValues, isFormField } from "./schema";
import type { CompanyFormInput, CompanyFormOutput } from "./schema";

interface CreateProps {
  mode: "create";
  company?: undefined;
  onDone?: undefined;
}
interface EditProps {
  mode: "edit";
  company: Company;
  /** Called after a successful save, with the saved company. */
  onDone: (company: Company) => void;
}

type CompanyFormProps = (CreateProps | EditProps) & {
  orgId: string;
  members: Member[];
  currentUserId: string;
  onCancel?: () => void;
  cancelHref?: string;
  /** Called with a short status sentence for the polite live region. */
  announce?: (message: string) => void;
};

/** What the conflict review compares: the version the user opened, the latest, and their edits. */
interface Review {
  base: Company;
  latest: Company;
  mine: CompanyEditValues;
}

/**
 * Create / edit form. Edits send only the changed fields plus `expectedVersion`. On a version
 * conflict the user's input stays on screen and nothing is overwritten (D-044); "Load latest
 * version" is an explicit reset.
 */
export function CompanyForm(props: CompanyFormProps) {
  const { orgId, members, currentUserId, onCancel, cancelHref, announce } = props;
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const [conflict, setConflict] = useState(false);
  // Set when the latest record could be re-read: the field-level review (D-060).
  const [review, setReview] = useState<Review | null>(null);
  const [conflictCount, setConflictCount] = useState(0);
  // The version the user is editing: the loaded record, or the one fetched by "Load latest".
  const [base, setBase] = useState<Company | undefined>(props.company);

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<CompanyFormInput, unknown, CompanyFormOutput>({
    resolver: zodResolver(companyFormSchema),
    defaultValues: companyToFormValues(props.company, currentUserId),
  });

  function apply(result: CompanyResult, mine?: CompanyEditValues) {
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
    let focused = false;
    for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
      if (isFormField(name)) {
        setError(name, { message }, { shouldFocus: !focused });
        focused = true;
      }
    }
  }

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined);
    setConflict(false);
    setReview(null);
    if (base === undefined) {
      startTransition(async () => {
        // On success the action redirects to the new company and never returns.
        apply(await createCompany(orgId, values));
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
      const result = await updateCompany(orgId, current.id, {
        expectedVersion: current.version,
        ...changes,
      });
      if (result.ok && result.company !== undefined) {
        props.onDone?.(result.company);
        return;
      }
      apply(result, outputEditValues(values));
    });
  });

  function loadLatest() {
    if (base === undefined) return;
    const current = base;
    startTransition(async () => {
      const result = await loadLatestCompany(orgId, current.id);
      if (result.ok && result.company !== undefined) {
        setBase(result.company);
        reset(companyToFormValues(result.company));
        setConflict(false);
        setReview(null);
        setFormError(undefined);
        announce?.("Loaded the latest version. Your edits were replaced.");
      } else {
        apply(result);
      }
    });
  }

  const reviewItems = useMemo(() => {
    if (review === null) return [];
    const owners = new Map(members.map((member) => [member.userId, member.displayName]));
    const latestValues = companyEditValues(review.latest);
    const merge = mergeOnConflict(
      COMPANY_EDIT_FIELDS,
      companyEditValues(review.base),
      latestValues,
      review.mine,
    );
    return conflictItems(
      COMPANY_EDIT_FIELDS,
      merge,
      latestValues,
      review.mine,
      COMPANY_FIELD_LABELS,
      (field, values) => formatCompanyField(field, values, owners),
    );
  }, [review, members]);

  /** Puts the user's edits on top of the latest version in the form. Does not save. */
  function applyMine() {
    if (review === null) return;
    const { base: opened, latest, mine } = review;
    const merge = mergeOnConflict(
      COMPANY_EDIT_FIELDS,
      companyEditValues(opened),
      companyEditValues(latest),
      mine,
    );
    setBase(latest);
    reset({ ...companyToFormValues(latest), ...merge.values });
    setConflict(false);
    setReview(null);
    setFormError(undefined);
    announce?.("Your changes are on top of the latest version. Review them, then save.");
  }

  const submitLabel = props.mode === "create" ? "Create company" : "Save changes";

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
      <TextField
        id="company-name"
        label="Name"
        autoComplete="organization"
        error={errors.name}
        className="h-10"
        {...register("name")}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          id="company-domain"
          label="Domain"
          placeholder="acme.com"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.domain}
          className="h-10"
          {...register("domain")}
        />
        <TextField
          id="company-website"
          label="Website"
          type="url"
          inputMode="url"
          placeholder="https://acme.com"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.website}
          className="h-10"
          {...register("website")}
        />
        <TextField
          id="company-phone"
          label="Phone"
          type="tel"
          autoComplete="tel"
          error={errors.phone}
          className="h-10"
          {...register("phone")}
        />
        <TextField
          id="company-industry"
          label="Industry"
          autoComplete="off"
          error={errors.industry}
          className="h-10"
          {...register("industry")}
        />
      </div>
      <OwnerSelect
        id="company-owner"
        members={members}
        currentUserId={currentUserId}
        currentOwnerId={props.company?.ownerId ?? null}
        error={errors.ownerId}
        {...register("ownerId")}
      />
      <TextAreaField
        id="company-description"
        label="Description"
        rows={4}
        error={errors.description}
        {...register("description")}
      />

      <FormError message={review === null ? formError : undefined} />
      {conflict && review !== null ? (
        <ConflictReview
          entity="company"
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
