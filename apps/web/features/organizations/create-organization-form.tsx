"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { createOrganizationRequestSchema } from "@atlas/contracts";
import { FormError, TextField } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { createOrganization } from "./actions";
import type { CreateOrganizationInput } from "./schemas";
import { slugify } from "./slugify";

export function CreateOrganizationForm({ canCancel }: { canCancel: boolean }) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  // Until the user edits the slug themselves, it follows the name.
  const [slugEdited, setSlugEdited] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitted },
  } = useForm<CreateOrganizationInput>({
    resolver: zodResolver(createOrganizationRequestSchema),
    defaultValues: { name: "", slug: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined);
    startTransition(async () => {
      // On success the action redirects and never returns.
      const result = await createOrganization(values);
      if (result.formError) setFormError(result.formError);
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if (name === "name" || name === "slug") {
          setError(name, { message }, { shouldFocus: true });
        }
      }
    });
  });

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
      <TextField
        id="name"
        label="Organization name"
        autoComplete="organization"
        error={errors.name}
        {...register("name", {
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            if (!slugEdited) {
              setValue("slug", slugify(event.target.value), { shouldValidate: isSubmitted });
            }
          },
        })}
      />
      <TextField
        id="slug"
        label="URL name"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        error={errors.slug}
        {...register("slug", {
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            // Clearing the field hands control back to the name.
            setSlugEdited(event.target.value !== "");
          },
        })}
      />
      <p className="text-sm text-muted-foreground">
        3 to 48 lowercase letters, numbers and hyphens. Must be unique.
      </p>
      <FormError message={formError} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Creating…" : "Create organization"}
      </Button>
      {canCancel ? (
        <Link
          href="/app"
          className="text-center text-sm font-medium text-foreground underline underline-offset-4"
        >
          Cancel
        </Link>
      ) : null}
    </form>
  );
}
