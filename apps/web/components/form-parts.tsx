"use client";

import type { ComponentProps } from "react";
import type { FieldError as RhfFieldError } from "react-hook-form";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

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

type TextAreaFieldProps = Omit<ComponentProps<typeof Textarea>, "id"> & {
  id: string;
  label: string;
  error: RhfFieldError | undefined;
};

/** Labelled textarea with an error message linked through aria-describedby. */
export function TextAreaField({ id, label, error, ...textareaProps }: TextAreaFieldProps) {
  const errorId = `${id}-error`;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...textareaProps}
      />
      {error ? <FieldError id={errorId}>{error.message}</FieldError> : null}
    </Field>
  );
}

type SelectFieldProps = Omit<ComponentProps<typeof NativeSelect>, "id"> & {
  id: string;
  label: string;
  error: RhfFieldError | undefined;
};

/** Labelled native select with an error message linked through aria-describedby. */
export function SelectField({ id, label, error, children, ...selectProps }: SelectFieldProps) {
  const errorId = `${id}-error`;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <NativeSelect
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...selectProps}
      >
        {children}
      </NativeSelect>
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
