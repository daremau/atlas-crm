"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { TASK_PRIORITIES } from "@atlas/contracts";
import type { Member, Task } from "@atlas/contracts";
import { ConflictNotice } from "@/components/conflict-notice";
import { FormError, SelectField, TextAreaField, TextField } from "@/components/form-parts";
import { OwnerSelect } from "@/components/owner-select";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { CompanyCombobox } from "@/features/companies/company-combobox";
import type { CompanyOption } from "@/features/companies/search";
import { ContactCombobox } from "@/features/contacts/contact-combobox";
import type { ContactOption } from "@/features/contacts/search";
import { DealCombobox } from "@/features/deals/deal-combobox";
import type { DealOption } from "@/features/deals/search";
import { createTask, loadLatestTask, updateTask } from "./actions";
import type { TaskResult } from "./actions";
import {
  changedTaskFields,
  isTaskFormField,
  taskFormSchema,
  taskToFormValues,
  toCreateTask,
} from "./schema";
import type { TaskFormInput, TaskFormOutput } from "./schema";

interface CreateProps {
  mode: "create";
  task?: undefined;
  onDone?: undefined;
  /** Preselected from `?companyId=` / `?contactId=` / `?dealId=` (the "Add task" links). */
  initialCompany: CompanyOption | null;
  initialContact: ContactOption | null;
  initialDeal: DealOption | null;
}
interface EditProps {
  mode: "edit";
  task: Task;
  /** Called after a successful save. */
  onDone: (task: Task) => void;
  initialCompany?: undefined;
  initialContact?: undefined;
  initialDeal?: undefined;
}

type TaskFormProps = (CreateProps | EditProps) & {
  orgId: string;
  members: Member[];
  currentUserId: string;
  /** `tasks.write.all`: may assign the task to anyone. Otherwise the assignee is the caller. */
  canChooseAssignee: boolean;
  onCancel?: () => void;
  cancelHref?: string;
  /** Called with a short status sentence for the polite live region. */
  announce?: (message: string) => void;
};

function companyOf(task: Task | undefined): CompanyOption | null {
  return task?.company ?? null;
}

function contactOf(task: Task | undefined): ContactOption | null {
  const linked = task?.contact;
  if (linked === undefined || linked === null) return null;
  return { id: linked.id, fullName: linked.fullName, email: null, companyName: null };
}

function dealOf(task: Task | undefined): DealOption | null {
  return task?.deal ?? null;
}

/**
 * Create / edit form. Edits send only the changed fields plus `expectedVersion`. On a version
 * conflict the user's input stays on screen and nothing is overwritten (D-044); "Load latest
 * version" is an explicit reset.
 */
export function TaskForm(props: TaskFormProps) {
  const { orgId, members, currentUserId, canChooseAssignee, onCancel, cancelHref, announce } =
    props;
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const [conflict, setConflict] = useState(false);
  // Set when the latest record could be re-read: "Load latest version" resets onto it.
  const [latest, setLatest] = useState<Task | null>(null);
  // The version the user is editing: the loaded record, or the one fetched by "Load latest".
  const [base, setBase] = useState<Task | undefined>(props.task);
  // What the pickers show; the form values are just their ids.
  const [company, setCompany] = useState<CompanyOption | null>(
    props.mode === "create" ? props.initialCompany : companyOf(props.task),
  );
  const [contact, setContact] = useState<ContactOption | null>(
    props.mode === "create" ? props.initialContact : contactOf(props.task),
  );
  const [deal, setDeal] = useState<DealOption | null>(
    props.mode === "create" ? props.initialDeal : dealOf(props.task),
  );

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors },
  } = useForm<TaskFormInput, unknown, TaskFormOutput>({
    resolver: zodResolver(taskFormSchema),
    defaultValues:
      props.mode === "create"
        ? taskToFormValues(undefined, {
            assignedTo: currentUserId,
            companyId: props.initialCompany?.id ?? "",
            contactId: props.initialContact?.id ?? "",
            dealId: props.initialDeal?.id ?? "",
          })
        : taskToFormValues(props.task),
  });

  function apply(result: TaskResult) {
    if (result.ok) return;
    setConflict(result.conflict === true);
    if (result.conflict === true) setLatest(result.latest ?? null);
    setFormError(result.formError);
    const pickers: Record<string, string> = {
      companyId: "task-company",
      contactId: "task-contact",
      dealId: "task-deal",
    };
    let focused = false;
    for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
      if (!isTaskFormField(name)) continue;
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
    setLatest(null);
    if (base === undefined) {
      startTransition(async () => {
        // On success the action redirects to the new task and never returns.
        apply(await createTask(orgId, toCreateTask(values, canChooseAssignee)));
      });
      return;
    }
    const changes = changedTaskFields(base, values);
    if (Object.keys(changes).length === 0) {
      setFormError("You haven't changed anything yet.");
      return;
    }
    const current = base;
    startTransition(async () => {
      const result = await updateTask(orgId, current.id, {
        expectedVersion: current.version,
        ...changes,
      });
      if (result.ok && result.task !== undefined) {
        props.onDone?.(result.task);
        return;
      }
      apply(result);
    });
  });

  function loadLatest() {
    if (base === undefined) return;
    const current = base;
    startTransition(async () => {
      const result = await loadLatestTask(orgId, current.id);
      if (result.ok && result.task !== undefined) {
        setBase(result.task);
        setCompany(companyOf(result.task));
        setContact(contactOf(result.task));
        setDeal(dealOf(result.task));
        reset(taskToFormValues(result.task));
        setConflict(false);
        setLatest(null);
        setFormError(undefined);
        announce?.("Loaded the latest version. Your edits were replaced.");
      } else {
        apply(result);
      }
    });
  }

  const submitLabel = props.mode === "create" ? "Create task" : "Save changes";
  const companyError = errors.companyId;
  const contactError = errors.contactId;
  const dealError = errors.dealId;

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
      <TextField
        id="task-title"
        label="Title"
        autoComplete="off"
        error={errors.title}
        className="h-10"
        {...register("title")}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          id="task-priority"
          label="Priority"
          error={errors.priority}
          {...register("priority")}
        >
          {TASK_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {priority === "LOW" ? "Low" : priority === "HIGH" ? "High" : "Medium"}
            </option>
          ))}
        </SelectField>
        <TextField
          id="task-due"
          label="Due date and time"
          type="datetime-local"
          error={errors.dueAt}
          className="h-10"
          {...register("dueAt")}
        />
      </div>

      {canChooseAssignee ? (
        <OwnerSelect
          id="task-assignee"
          label="Assignee"
          members={members}
          currentUserId={currentUserId}
          currentOwnerId={props.task?.assignedTo ?? currentUserId}
          error={errors.assignedTo}
          {...register("assignedTo")}
        />
      ) : (
        <Field>
          <FieldLabel htmlFor="task-assignee">Assignee</FieldLabel>
          {/* Not registered: the form value stays the caller's id and the API enforces it too. */}
          <NativeSelect
            id="task-assignee"
            disabled
            value={currentUserId}
            aria-describedby="task-assignee-hint"
          >
            <option value={currentUserId}>Me</option>
          </NativeSelect>
          <p id="task-assignee-hint" className="text-xs text-muted-foreground">
            Your tasks are assigned to you. Only a manager can give a task to someone else.
          </p>
        </Field>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field data-invalid={companyError ? true : undefined} className="min-w-0">
          <FieldLabel htmlFor="task-company">Company</FieldLabel>
          <CompanyCombobox
            id="task-company"
            orgId={orgId}
            value={company}
            noneLabel="No company"
            invalid={companyError !== undefined}
            describedBy={companyError ? "task-company-error" : undefined}
            onChange={(next) => {
              setCompany(next);
              setValue("companyId", next?.id ?? "", { shouldDirty: true });
            }}
          />
          {companyError ? (
            <FieldError id="task-company-error">{companyError.message}</FieldError>
          ) : null}
        </Field>

        <Field data-invalid={contactError ? true : undefined} className="min-w-0">
          <FieldLabel htmlFor="task-contact">Contact</FieldLabel>
          <ContactCombobox
            id="task-contact"
            orgId={orgId}
            value={contact}
            noneLabel="No contact"
            invalid={contactError !== undefined}
            describedBy={contactError ? "task-contact-error" : undefined}
            onChange={(next) => {
              setContact(next);
              setValue("contactId", next?.id ?? "", { shouldDirty: true });
            }}
          />
          {contactError ? (
            <FieldError id="task-contact-error">{contactError.message}</FieldError>
          ) : null}
        </Field>

        <Field data-invalid={dealError ? true : undefined} className="min-w-0">
          <FieldLabel htmlFor="task-deal">Deal</FieldLabel>
          <DealCombobox
            id="task-deal"
            orgId={orgId}
            value={deal}
            noneLabel="No deal"
            invalid={dealError !== undefined}
            describedBy={dealError ? "task-deal-error" : undefined}
            onChange={(next) => {
              setDeal(next);
              setValue("dealId", next?.id ?? "", { shouldDirty: true });
            }}
          />
          {dealError ? <FieldError id="task-deal-error">{dealError.message}</FieldError> : null}
        </Field>
      </div>

      <TextAreaField
        id="task-description"
        label="Description"
        rows={4}
        error={errors.description}
        {...register("description")}
      />

      <FormError message={latest === null ? formError : undefined} />
      {conflict ? (
        <section
          aria-labelledby="task-conflict-heading"
          className="flex flex-col items-start gap-2 rounded-xl border border-border p-4"
        >
          <h2 id="task-conflict-heading" className="text-lg font-semibold">
            This task changed since you opened it
          </h2>
          <ConflictNotice pending={pending} onLoadLatest={loadLatest} />
        </section>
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
