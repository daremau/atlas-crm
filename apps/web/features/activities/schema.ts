import { z } from "zod";
import { OCCURRED_AT_FUTURE_TOLERANCE_MS, userActivityTypeSchema } from "@atlas/contracts";
import { localInputToIso } from "./time";

export const FUTURE_TIME_MESSAGE = "That time is in the future. Use a task for upcoming work.";
export const BODY_MAX = 10000;
/** The character counter appears from here (the limit is 10,000). */
export const COUNTER_FROM = 9000;

export const ACTIVITY_FORM_FIELDS = ["type", "body", "occurredAt"] as const;
export type ActivityFormField = (typeof ACTIVITY_FORM_FIELDS)[number];

export function isFormField(value: unknown): value is ActivityFormField {
  return ACTIVITY_FORM_FIELDS.some((field) => field === value);
}

/**
 * The log form: `occurredAt` is the raw `datetime-local` string (browser zone). It is converted to
 * ISO UTC in the browser, just before the Server Action (D-066).
 */
export const activityFormSchema = z.object({
  type: userActivityTypeSchema,
  body: z
    .string()
    .trim()
    .min(1, "Enter some text")
    .max(BODY_MAX, `Text must be ${String(BODY_MAX)} characters or fewer`),
  occurredAt: z
    .string()
    .refine((value) => localInputToIso(value) !== null, "Enter a valid date and time")
    .refine((value) => {
      const iso = localInputToIso(value);
      return (
        typeof iso !== "string" ||
        new Date(iso).getTime() <= Date.now() + OCCURRED_AT_FUTURE_TOLERANCE_MS
      );
    }, FUTURE_TIME_MESSAGE),
});

export type ActivityFormInput = z.input<typeof activityFormSchema>;
export type ActivityFormOutput = z.output<typeof activityFormSchema>;

export const TYPE_COPY = {
  NOTE: { option: "Note", field: "Note", submit: "Add note", done: "Note added" },
  CALL: { option: "Call", field: "Call summary", submit: "Log call", done: "Call logged" },
  MEETING: {
    option: "Meeting",
    field: "Meeting summary",
    submit: "Log meeting",
    done: "Meeting logged",
  },
  EMAIL: { option: "Email", field: "Email summary", submit: "Log email", done: "Email logged" },
} as const;
