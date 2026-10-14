"use client";

import type { ComponentProps } from "react";
import type { FieldError as RhfFieldError } from "react-hook-form";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type TextFieldProps = Omit<ComponentProps<typeof Input>, "id"> & {
  id: string;
  label: string;
  error: RhfFieldError | undefined;
};

/** Labelled input with an error message linked through aria-describedby. */
export function TextField({ id, label, error, ...inputProps }: TextFieldProps) {
  const errorId = `${id}-error`;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...inputProps}
      />
      {error ? <FieldError id={errorId}>{error.message}</FieldError> : null}
    </Field>
  );
}

/** Form-level error region. Always rendered so screen readers announce changes. */
export function FormError({ message }: { message: string | undefined }) {
  return (
    <div role="alert" className="text-sm text-destructive empty:hidden">
      {message}
    </div>
  );
}
