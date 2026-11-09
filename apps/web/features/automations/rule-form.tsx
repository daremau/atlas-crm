"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { AutomationRule } from "@atlas/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { createAutomation, updateAutomation } from "./actions";
import type { AutomationFormState } from "./actions";
import type { StageOption } from "./format";

const INITIAL: AutomationFormState = {};

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

/**
 * One form for create and edit (CRM-050). WHEN is fixed to the only trigger; IF is an optional
 * stage and an optional value threshold (at least one); THEN is a create_task action. The Server
 * Action re-validates everything with the contracts.
 */
export function RuleForm({
  orgId,
  mode,
  stages,
  initial,
}: {
  orgId: string;
  mode: "create" | "edit";
  stages: StageOption[];
  initial?: AutomationRule;
}) {
  const action =
    mode === "create"
      ? createAutomation.bind(null, orgId)
      : updateAutomation.bind(null, orgId, initial?.id ?? "");
  const [state, formAction, pending] = useActionState<AutomationFormState, FormData>(
    action,
    INITIAL,
  );

  const stageCondition = initial?.conditions.find((condition) => condition.field === "stage");
  const valueCondition = initial?.conditions.find((condition) => condition.field === "value");
  const firstAction = initial?.actions[0];
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="flex flex-col gap-6">
      {mode === "edit" ? (
        <input type="hidden" name="expectedVersion" value={initial?.version ?? 1} />
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="rule-name">Rule name</Label>
        <Input
          id="rule-name"
          name="name"
          defaultValue={initial?.name ?? ""}
          required
          maxLength={100}
          aria-invalid={errors.name !== undefined}
          aria-describedby={errors.name === undefined ? undefined : "rule-name-error"}
        />
        <FieldError id="rule-name-error" message={errors.name} />
      </div>

      <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-4">
        <legend className="px-1 text-sm font-semibold">When</legend>
        <p className="text-sm text-muted-foreground">
          A deal moves to another stage. Conditions below are combined with AND.
        </p>
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-4">
        <legend className="px-1 text-sm font-semibold">If</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="rule-stage">Stage is</Label>
            <NativeSelect
              id="rule-stage"
              name="stageId"
              defaultValue={stageCondition?.value ?? ""}
              aria-describedby={errors.stageId === undefined ? undefined : "rule-stage-error"}
            >
              <option value="">Any stage</option>
              {stages.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.name}
                </option>
              ))}
            </NativeSelect>
            <FieldError id="rule-stage-error" message={errors.stageId} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="rule-value">Value is greater than</Label>
            <Input
              id="rule-value"
              name="value"
              inputMode="decimal"
              placeholder="20000"
              defaultValue={valueCondition?.value ?? ""}
              aria-describedby={errors.value === undefined ? undefined : "rule-value-error"}
            />
            <FieldError id="rule-value-error" message={errors.value} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">Set at least one of the two.</p>
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-4">
        <legend className="px-1 text-sm font-semibold">Then</legend>
        <div className="flex flex-col gap-2">
          <Label htmlFor="rule-task-title">Create task</Label>
          <Input
            id="rule-task-title"
            name="taskTitle"
            defaultValue={firstAction?.title ?? ""}
            required
            maxLength={200}
            placeholder="Review the deal"
            aria-invalid={errors.taskTitle !== undefined}
            aria-describedby={errors.taskTitle === undefined ? undefined : "rule-task-title-error"}
          />
          <FieldError id="rule-task-title-error" message={errors.taskTitle} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="rule-task-description">Task description (optional)</Label>
          <Textarea
            id="rule-task-description"
            name="taskDescription"
            defaultValue={firstAction?.description ?? ""}
            rows={3}
            maxLength={2000}
            aria-describedby={
              errors.taskDescription === undefined ? undefined : "rule-task-description-error"
            }
          />
          <FieldError id="rule-task-description-error" message={errors.taskDescription} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="rule-assignee">Assign to</Label>
            <NativeSelect
              id="rule-assignee"
              name="assignee"
              defaultValue={firstAction?.assignee ?? "rule_creator"}
            >
              <option value="rule_creator">Me (the rule creator)</option>
              <option value="deal_owner">The deal owner</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="rule-priority">Priority</Label>
            <NativeSelect
              id="rule-priority"
              name="priority"
              defaultValue={firstAction?.priority ?? "MEDIUM"}
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="rule-due">Due in (days)</Label>
            <Input
              id="rule-due"
              name="dueInDays"
              type="number"
              min={0}
              max={365}
              defaultValue={firstAction?.dueInDays ?? 3}
              aria-invalid={errors.dueInDays !== undefined}
              aria-describedby={errors.dueInDays === undefined ? undefined : "rule-due-error"}
            />
            <FieldError id="rule-due-error" message={errors.dueInDays} />
          </div>
        </div>
      </fieldset>

      <div className="flex items-center gap-2">
        <input
          id="rule-enabled"
          name="enabled"
          type="checkbox"
          defaultChecked={initial?.enabled ?? true}
          className="size-4 rounded border-input"
        />
        <Label htmlFor="rule-enabled">Enabled</Label>
      </div>

      {state.formError === undefined ? null : (
        <div role="alert" className="text-sm text-destructive">
          <p>
            {state.formError}
            {state.requestId === undefined ? "" : ` (Reference: ${state.requestId})`}
          </p>
          {state.conflict === true ? (
            <button
              type="button"
              onClick={() => {
                window.location.reload();
              }}
              className="mt-2 min-h-10 font-medium underline underline-offset-4"
            >
              Reload the latest version
            </button>
          ) : null}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Saving…" : mode === "create" ? "Create rule" : "Save changes"}
        </Button>
        <Link
          href="/app/automations"
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
