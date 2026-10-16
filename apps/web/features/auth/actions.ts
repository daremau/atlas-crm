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
    // Generic on purpose: never reveal whether the account exists. Other codes (for example
    // email_not_confirmed once confirmations are on) must not be reported as bad credentials.
    const isCredentials = error.code === "invalid_credentials";
    return { ok: false, formError: isCredentials ? "Invalid email or password" : GENERIC_ERROR };
  }

  redirect(safeNext(next) ?? "/app");
}

export async function signUp(input: SignUpInput, next?: string | null): Promise<FormState> {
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

  redirect(safeNext(next) ?? "/app");
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    // The Auth server could not revoke the session (supabase-js then keeps the local session).
    // Still clear this browser's cookies so the user is signed out here; rethrow if even that fails.
    const local = await supabase.auth.signOut({ scope: "local" });
    if (local.error) throw new Error("Sign-out failed", { cause: local.error });
  }
  redirect("/sign-in");
}
