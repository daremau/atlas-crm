"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { Contact, Member } from "@atlas/contracts";
import { ConflictNotice } from "@/components/conflict-notice";
import { ConflictReview } from "@/components/conflict-review";
import { FormError, TextAreaField, TextField } from "@/components/form-parts";
import { OwnerSelect } from "@/components/owner-select";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { CompanyCombobox } from "@/features/companies/company-combobox";
import type { CompanyOption } from "@/features/companies/search";
import { conflictItems, mergeOnConflict } from "@/features/shared/conflict";
import { createContact, loadLatestContact, updateContact } from "./actions";
import type { ContactResult } from "./actions";
import {
  CONTACT_EDIT_FIELDS,
  CONTACT_FIELD_LABELS,
  contactEditValues,
  formatContactField,
  outputEditValues,
} from "./conflict";
import type { ContactEditValues } from "./conflict";
import { changedFields, contactFormSchema, contactToFormValues, isFormField } from "./schema";
import type { ContactFormInput, ContactFormOutput } from "./schema";

interface CreateProps {
  mode: "create";
  contact?: undefined;
  onDone?: undefined;
  /** A company to preselect, e.g. from the "Add contact" link on a company page. */
  initialCompany: CompanyOption | null;
}
interface EditProps {
  mode: "edit";
  contact: Contact;
  /** Called after a successful save, with the saved contact. */
  onDone: (contact: Contact) => void;
  initialCompany?: undefined;
}

type ContactFormProps = (CreateProps | EditProps) & {
  orgId: string;
  members: Member[];
  currentUserId: string;
  onCancel?: () => void;
  cancelHref?: string;
  /** Called with a short status sentence for the polite live region. */
  announce?: (message: string) => void;
};

function optionOf(contact: Contact | undefined): CompanyOption | null {
  return contact?.company ?? null;
}

/** What the conflict review compares: the version the user opened, the latest, and their edits. */
interface Review {
  base: Contact;
  latest: Contact;
  mine: ContactEditValues;
}

/**
 * Create / edit form. Edits send only the changed fields plus `expectedVersion`. On a version
 * conflict the user's input stays on screen and nothing is overwritten (D-044); "Load latest
 * version" is an explicit reset.
 */
export function ContactForm(props: ContactFormProps) {
  const { orgId, members, currentUserId, onCancel, cancelHref, announce } = props;
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const [conflict, setConflict] = useState(false);
  // Set when the latest record could be re-read: the field-level review (D-060).
  const [review, setReview] = useState<Review | null>(null);
  const [conflictCount, setConflictCount] = useState(0);
  // The version the user is editing: the loaded record, or the one fetched by "Load latest".
  const [base, setBase] = useState<Contact | undefined>(props.contact);
  // What the company picker shows; the form value is just its id.
  const [company, setCompany] = useState<CompanyOption | null>(
    props.mode === "create" ? props.initialCompany : optionOf(props.contact),
  );

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors },
  } = useForm<ContactFormInput, unknown, ContactFormOutput>({
    resolver: zodResolver(contactFormSchema),
    defaultValues: contactToFormValues(props.contact, {
      ownerId: currentUserId,
      companyId: props.initialCompany?.id ?? "",
    }),
  });

  function apply(result: ContactResult, mine?: ContactEditValues) {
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
      if (!isFormField(name)) continue;
      setError(name, { message }, { shouldFocus: !focused && name !== "companyId" });
      // The company picker is not a registered input, so move focus to it by hand.
      if (!focused && name === "companyId") document.getElementById("contact-company")?.focus();
      focused = true;
    }
  }

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined);
    setConflict(false);
    setReview(null);
    if (base === undefined) {
      startTransition(async () => {
        // On success the action redirects to the new contact and never returns.
        apply(await createContact(orgId, values));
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
      const result = await updateContact(orgId, current.id, {
        expectedVersion: current.version,
        ...changes,
      });
      if (result.ok && result.contact !== undefined) {
        props.onDone?.(result.contact);
        return;
      }
      apply(result, outputEditValues(values));
    });
  });

  function loadLatest() {
    if (base === undefined) return;
    const current = base;
    startTransition(async () => {
      const result = await loadLatestContact(orgId, current.id);
      if (result.ok && result.contact !== undefined) {
        setBase(result.contact);
        setCompany(optionOf(result.contact));
        reset(contactToFormValues(result.contact));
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
    const companies = new Map<string, string>();
    for (const option of [review.base.company, review.latest.company, company]) {
      if (option !== null) companies.set(option.id, option.name);
    }
    const latestValues = contactEditValues(review.latest);
    const merge = mergeOnConflict(
      CONTACT_EDIT_FIELDS,
      contactEditValues(review.base),
      latestValues,
      review.mine,
    );
    return conflictItems(
      CONTACT_EDIT_FIELDS,
      merge,
      latestValues,
      review.mine,
      CONTACT_FIELD_LABELS,
      (field, values) => formatContactField(field, values, { owners, companies }),
    );
  }, [review, members, company]);

  /** Puts the user's edits on top of the latest version in the form. Does not save. */
  function applyMine() {
    if (review === null) return;
    const { base: opened, latest, mine } = review;
    const merge = mergeOnConflict(
      CONTACT_EDIT_FIELDS,
      contactEditValues(opened),
      contactEditValues(latest),
      mine,
    );
    setBase(latest);
    reset({ ...contactToFormValues(latest), ...merge.values });
    // The picker shows the latest company where the merge took theirs; otherwise it stays mine.
    if (merge.values.companyId === (latest.companyId ?? "")) setCompany(optionOf(latest));
    setConflict(false);
    setReview(null);
    setFormError(undefined);
    announce?.("Your changes are on top of the latest version. Review them, then save.");
  }

  const submitLabel = props.mode === "create" ? "Create contact" : "Save changes";
  const companyError = errors.companyId;

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          id="contact-first-name"
          label="First name"
          autoComplete="given-name"
          error={errors.firstName}
          className="h-10"
          {...register("firstName")}
        />
        <TextField
          id="contact-last-name"
          label="Last name"
          autoComplete="family-name"
          error={errors.lastName}
          className="h-10"
          {...register("lastName")}
        />
        <TextField
          id="contact-email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.email}
          className="h-10"
          {...register("email")}
        />
        <TextField
          id="contact-phone"
          label="Phone"
          type="tel"
          autoComplete="off"
          error={errors.phone}
          className="h-10"
          {...register("phone")}
        />
        <TextField
          id="contact-job-title"
          label="Job title"
          autoComplete="off"
          error={errors.jobTitle}
          className="h-10"
          {...register("jobTitle")}
        />
        <Field data-invalid={companyError ? true : undefined} className="min-w-0">
          <FieldLabel htmlFor="contact-company">Company</FieldLabel>
          <CompanyCombobox
            id="contact-company"
            orgId={orgId}
            value={company}
            noneLabel="No company"
            invalid={companyError !== undefined}
            describedBy={companyError ? "contact-company-error" : undefined}
            onChange={(next) => {
              setCompany(next);
              setValue("companyId", next?.id ?? "", { shouldDirty: true });
            }}
          />
          {companyError ? (
            <FieldError id="contact-company-error">{companyError.message}</FieldError>
          ) : null}
        </Field>
      </div>
      <OwnerSelect
        id="contact-owner"
        members={members}
        currentUserId={currentUserId}
        currentOwnerId={props.contact?.ownerId ?? null}
        error={errors.ownerId}
        {...register("ownerId")}
      />
      <TextAreaField
        id="contact-notes"
        label="Notes"
        rows={4}
        error={errors.notes}
        {...register("notes")}
      />

      <FormError message={review === null ? formError : undefined} />
      {conflict && review !== null ? (
        <ConflictReview
          entity="contact"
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
