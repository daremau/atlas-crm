"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { createInvitationRequestSchema } from "@atlas/contracts";
import type { CreateInvitationRequest, Role } from "@atlas/contracts";
import { FormError, TextField } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { roleLabel } from "@/features/organizations/roles";
import { createInvitation } from "./actions";

interface CreatedLink {
  acceptUrl: string;
  email: string;
}

/**
 * Invite someone by email. There is no email sending (non-goal): on success the link is shown
 * once, with a Copy button and a selectable fallback, for the inviter to share themselves.
 */
export function InviteMemberForm({ orgId, roles }: { orgId: string; roles: readonly Role[] }) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const [created, setCreated] = useState<CreatedLink>();
  const [announcement, setAnnouncement] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const linkRef = useRef<HTMLInputElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const defaultRole: Role = roles.includes("SALES_REP") ? "SALES_REP" : (roles[0] ?? "SALES_REP");
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<CreateInvitationRequest>({
    resolver: zodResolver(createInvitationRequestSchema),
    defaultValues: { email: "", role: defaultRole },
  });

  useEffect(
    () => () => {
      clearTimeout(copyTimer.current);
    },
    [],
  );

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined);
    setAnnouncement("");
    setCopyState("idle");
    startTransition(async () => {
      const result = await createInvitation(orgId, values);
      if (result.ok) {
        setCreated({ acceptUrl: result.acceptUrl, email: result.email });
        setAnnouncement("Invitation created. The link is shown below.");
        reset({ email: "", role: values.role });
        return;
      }
      if (result.formError) setFormError(result.formError);
      const { fieldErrors } = result;
      if (fieldErrors?.email)
        setError("email", { message: fieldErrors.email }, { shouldFocus: true });
      if (fieldErrors?.role) setError("role", { message: fieldErrors.role });
    });
  });

  async function copyLink() {
    if (created === undefined) return;
    clearTimeout(copyTimer.current);
    try {
      await navigator.clipboard.writeText(created.acceptUrl);
      setCopyState("copied");
      setAnnouncement("Link copied to the clipboard");
      copyTimer.current = setTimeout(() => {
        setCopyState("idle");
      }, 2000);
    } catch {
      // Clipboard access can be blocked (insecure origin, permissions): fall back to selecting.
      linkRef.current?.focus();
      linkRef.current?.select();
      setCopyState("failed");
      setAnnouncement("Could not copy automatically. The link is selected: copy it manually.");
    }
  }

  return (
    <section aria-labelledby="invite-heading" className="flex flex-col gap-4">
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <h2 id="invite-heading" className="text-lg font-semibold tracking-tight">
        Invite a member
      </h2>
      <form
        onSubmit={(event) => void onSubmit(event)}
        noValidate
        className="flex flex-col gap-4 rounded-xl border border-border p-4"
      >
        <TextField
          id="invite-email"
          label="Email"
          type="email"
          autoComplete="off"
          error={errors.email}
          {...register("email")}
        />
        <Field data-invalid={errors.role ? true : undefined}>
          <FieldLabel htmlFor="invite-role">Role</FieldLabel>
          <select
            id="invite-role"
            aria-invalid={errors.role ? true : undefined}
            aria-describedby={errors.role ? "invite-role-error" : undefined}
            className="h-10 w-full rounded-lg border border-input bg-background px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            {...register("role")}
          >
            {roles.map((role) => (
              <option key={role} value={role}>
                {roleLabel(role)}
              </option>
            ))}
          </select>
          {errors.role ? (
            <FieldError id="invite-role-error">{errors.role.message}</FieldError>
          ) : null}
        </Field>
        <FormError message={formError} />
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Creating invitation…" : "Create invitation"}
        </Button>
      </form>

      {created ? (
        <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-muted/40 p-4">
          <p className="text-sm font-medium [overflow-wrap:anywhere]">
            Invitation link for {created.email}
          </p>
          <p className="text-sm text-muted-foreground">
            Share this link with the invitee. It is shown only once and expires in 7 days.
          </p>
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
            <Input
              ref={linkRef}
              readOnly
              aria-label="Invitation link"
              value={created.acceptUrl}
              onFocus={(event) => {
                event.currentTarget.select();
              }}
              className="h-10 min-w-0 flex-1"
            />
            <Button type="button" size="lg" onClick={() => void copyLink()}>
              {copyState === "copied" ? (
                <>
                  <Check data-icon="inline-start" aria-hidden="true" />
                  Copied
                </>
              ) : (
                "Copy link"
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => {
                setCreated(undefined);
                setAnnouncement("");
                setCopyState("idle");
              }}
            >
              Done
            </Button>
          </div>
          {copyState === "failed" ? (
            // Visible twin of the live-region announcement; hidden from AT to avoid a double read.
            <p aria-hidden="true" data-testid="copy-failed" className="text-sm text-destructive">
              Couldn&apos;t copy. Select the link and copy it manually.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
