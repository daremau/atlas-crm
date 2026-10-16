"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { Company, Member } from "@atlas/contracts";
import { FormError, TextAreaField, TextField } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { createCompany, loadLatestCompany, updateCompany } from "./actions";
import type { CompanyResult } from "./actions";
import { OwnerSelect } from "./owner-select";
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

  function apply(result: CompanyResult) {
    if (result.ok) return;
    setConflict(result.conflict === true);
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
      apply(result);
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
        setFormError(undefined);
        announce?.("Loaded the latest version. Your edits were replaced.");
      } else {
        apply(result);
      }
    });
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

      <FormError message={formError} />
      {conflict ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">
            Your changes are still in the form. Loading the latest version replaces them.
          </p>
          <Button type="button" variant="outline" size="lg" disabled={pending} onClick={loadLatest}>
            Load latest version
          </Button>
        </div>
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
