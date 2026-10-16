"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { signIn } from "./actions";
import { FormError, TextField } from "@/components/form-parts";
import { authLinkHref } from "./auth-links";
import { signInSchema, type SignInInput } from "./schemas";

export function SignInForm({ next }: { next: string | undefined }) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined);
    startTransition(async () => {
      // On success the action redirects and never returns.
      const result = await signIn(values, next);
      if (result.formError) setFormError(result.formError);
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if (name === "email" || name === "password")
          setError(name, { message }, { shouldFocus: true });
      }
    });
  });

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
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
        autoComplete="current-password"
        error={errors.password}
        {...register("password")}
      />
      <FormError message={formError} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        No account yet?{" "}
        <Link
          href={authLinkHref("/sign-up", next)}
          className="font-medium text-foreground underline underline-offset-4"
        >
          Create account
        </Link>
      </p>
    </form>
  );
}
