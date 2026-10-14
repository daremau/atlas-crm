"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "./safe-next";
import {
  signInSchema,
  signUpSchema,
  type FormState,
  type SignInInput,
  type SignUpInput,
} from "./schemas";

const GENERIC_ERROR = "Something went wrong. Please try again.";

function fieldErrorsFrom(error: { issues: { path: PropertyKey[]; message: string }[] }) {
  const fieldErrors: NonNullable<FormState["fieldErrors"]> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if ((key === "email" || key === "password" || key === "displayName") && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export async function signIn(input: SignInInput, next?: string | null): Promise<FormState> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrorsFrom(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Generic on purpose: never reveal whether the account exists.
    const isCredentials = error.code === "invalid_credentials" || error.status === 400;
    return { ok: false, formError: isCredentials ? "Invalid email or password" : GENERIC_ERROR };
  }

  redirect(safeNext(next) ?? "/app");
}

export async function signUp(input: SignUpInput): Promise<FormState> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrorsFrom(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    // The CRM-008 trigger reads display_name from the user metadata.
    options: { data: { display_name: parsed.data.displayName } },
  });
  if (error) {
    if (error.code === "user_already_exists") {
      return { ok: false, fieldErrors: { email: "An account with this email already exists" } };
    }
    if (error.code === "weak_password") {
      return { ok: false, fieldErrors: { password: "Choose a stronger password" } };
    }
    return { ok: false, formError: GENERIC_ERROR };
  }

  redirect("/app");
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/sign-in");
}
