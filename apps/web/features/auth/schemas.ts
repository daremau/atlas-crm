import { z } from "zod";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password"),
});

export const signUpSchema = z.object({
  // Mirrors the profiles.display_name check from CRM-008 (1-100 chars after trimming).
  displayName: z
    .string()
    .trim()
    .min(1, "Enter your name")
    .max(100, "Name must be 100 characters or fewer"),
  email: emailSchema,
  // 8 is the local Supabase minimum; 72 is bcrypt's input limit.
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be 72 characters or fewer"),
});

export type SignInInput = z.input<typeof signInSchema>;
export type SignUpInput = z.input<typeof signUpSchema>;

export interface FormState {
  ok: false;
  formError?: string;
  fieldErrors?: Partial<Record<"email" | "password" | "displayName", string>>;
}
