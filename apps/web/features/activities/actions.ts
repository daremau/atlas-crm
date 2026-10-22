"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createActivityRequestSchema } from "@atlas/contracts";
import { zodFieldErrors } from "@/features/shared/messages";
import { ApiError } from "@/lib/api/errors";
import { createActivityRequest } from "./api";
import { activityFailure } from "./messages";
import type { ActivityActionState } from "./messages";
import { isFormField } from "./schema";

export type ActivityResult = ActivityActionState;

const idSchema = z.uuid();

/**
 * Server Action: validates again (never trust the client), calls the API, refreshes the page.
 * `input` carries `occurredAt` as an ISO UTC string already (converted in the browser, which is
 * the only place that knows the user's time zone) or omits it for "now".
 */
export async function createActivity(orgId: string, input: unknown): Promise<ActivityResult> {
  const id = idSchema.safeParse(orgId);
  if (!id.success) return { ok: false, formError: "That organization could not be found." };
  const body = createActivityRequestSchema.safeParse(input);
  if (!body.success) {
    const fieldErrors = zodFieldErrors(body.error, isFormField);
    if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
    return { ok: false, formError: body.error.issues[0]?.message ?? "Check the details." };
  }
  try {
    await createActivityRequest(id.data, body.data);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") {
      redirect("/sign-in");
    }
    return activityFailure(error);
  }
  refresh();
  return { ok: true };
}
