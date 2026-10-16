"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { signUp } from "./actions";
import { FormError, TextField } from "@/components/form-parts";
import { authLinkHref } from "./auth-links";
import { signUpSchema, type SignUpInput } from "./schemas";

export function SignUpForm({ next }: { next: string | undefined }) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { displayName: "", email: "", password: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined);
    startTransition(async () => {
      // On success the action redirects and never returns.
      const result = await signUp(values, next);
      if (result.formError) setFormError(result.formError);
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if (name === "displayName" || name === "email" || name === "password") {
          setError(name, { message }, { shouldFocus: true });
        }
      }
    });
  });

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
      <TextField
        id="displayName"
        label="Name"
        autoComplete="name"
        error={errors.displayName}
        {...register("displayName")}
      />
      <TextField
        id="email"
        label="Email"
        type="email"
        autoComplete="email"
        error={errors.email}
        {...register("email")}
      />
      <TextField
        id="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        error={errors.password}
        {...register("password")}
      />
      <p className="text-sm text-muted-foreground">At least 8 characters.</p>
      <FormError message={formError} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={authLinkHref("/sign-in", next)}
          className="font-medium text-foreground underline underline-offset-4"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
