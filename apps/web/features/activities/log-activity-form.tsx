"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { UserActivityType } from "@atlas/contracts";
import { FormError, TextAreaField, TextField } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { createActivity } from "./actions";
import { activityFormSchema, COUNTER_FROM, BODY_MAX, isFormField, TYPE_COPY } from "./schema";
import type { ActivityFormInput, ActivityFormOutput } from "./schema";
import { localInputToIso } from "./time";
import type { ActivityLinks } from "./links";

const TYPES = ["NOTE", "CALL", "MEETING", "EMAIL"] as const satisfies readonly UserActivityType[];

/**
 * Log a note, call, meeting or email. The links (D-064) come from the page as props. On success
 * the form resets (keeping the chosen type), a polite live region announces it, and focus stays in
 * the text field so another entry can follow. On an older page it returns to the first one.
 */
export function LogActivityForm({
  orgId,
  links,
  alsoOn,
  firstPageHref,
}: {
  orgId: string;
  links: ActivityLinks;
  /** Names of the other records the entry will also appear on. */
  alsoOn: readonly string[];
  /** Set when the viewer is on an older page: the first page to return to after saving. */
  firstPageHref: string | undefined;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors },
  } = useForm<ActivityFormInput, unknown, ActivityFormOutput>({
    resolver: zodResolver(activityFormSchema),
    defaultValues: { type: "NOTE", body: "", occurredAt: "" },
  });

  const type = useWatch({ control, name: "type" });
  const bodyLength = useWatch({ control, name: "body" }).length;
  const copy = TYPE_COPY[type];
  const bodyRegistration = register("body");

  function submit(values: ActivityFormOutput) {
    setFormError(undefined);
    setAnnouncement("");
    // The user's zone is only known here, in the browser (D-066).
    const occurredAt = localInputToIso(values.occurredAt);
    startTransition(async () => {
      const result = await createActivity(orgId, {
        type: values.type,
        body: values.body,
        ...(typeof occurredAt === "string" ? { occurredAt } : {}),
        ...links,
      });
      if (result.ok) {
        reset({ type: values.type, body: "", occurredAt: "" });
        setAnnouncement(TYPE_COPY[values.type].done);
        if (firstPageHref !== undefined) router.push(firstPageHref);
        bodyRef.current?.focus();
        return;
      }
      setFormError(result.formError);
      let focused = false;
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if (!isFormField(name)) continue;
        setError(name, { message }, { shouldFocus: !focused });
        focused = true;
      }
    });
  }

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit(submit)(event);
      }}
      noValidate
      aria-label="Log activity"
      className="flex flex-col gap-4 rounded-xl border border-border p-4"
    >
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Type</legend>
        <div className="flex flex-wrap gap-2">
          {TYPES.map((value) => (
            <label
              key={value}
              className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-input px-3 text-sm font-medium has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
            >
              <input type="radio" value={value} className="sr-only" {...register("type")} />
              {TYPE_COPY[value].option}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1">
        <TextAreaField
          id="activity-body"
          label={copy.field}
          error={errors.body}
          rows={3}
          {...bodyRegistration}
          ref={(node) => {
            bodyRegistration.ref(node);
            bodyRef.current = node;
          }}
        />
        {bodyLength >= COUNTER_FROM ? (
          <p
            className={`text-xs tabular-nums ${bodyLength > BODY_MAX ? "text-destructive" : "text-muted-foreground"}`}
          >
            {bodyLength} / {BODY_MAX}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        <TextField
          id="activity-when"
          label="When"
          type="datetime-local"
          error={errors.occurredAt}
          aria-describedby={errors.occurredAt ? "activity-when-error" : "activity-when-hint"}
          {...register("occurredAt")}
        />
        <p id="activity-when-hint" className="text-sm text-muted-foreground">
          Leave blank for now
        </p>
      </div>

      {alsoOn.length > 0 ? (
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          Also appears on: {alsoOn.join(" · ")}
        </p>
      ) : null}

      <FormError message={formError} />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Saving…" : copy.submit}
        </Button>
        <p role="status" className="text-sm empty:hidden">
          {announcement}
        </p>
      </div>
    </form>
  );
}
