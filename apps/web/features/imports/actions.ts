"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { createImport, getRejectReport } from "./api";
import { importFileError } from "./format";
import type { ImportUploadState } from "./format";

/**
 * Server Action for the CSV upload (CRM-047). It re-validates the organization and the file (the
 * client pre-check is only UX), forwards a fresh multipart body to the API and redirects to the
 * progress page. `redirect()` is called after the try/catch so its control-flow error is never
 * swallowed by the error handling.
 */
export async function uploadImport(
  orgId: string,
  _previous: ImportUploadState,
  formData: FormData,
): Promise<ImportUploadState> {
  const id = z.uuid().safeParse(orgId);
  if (!id.success) return { formError: "That organization could not be found." };
  const file = formData.get("file");
  if (!(file instanceof File)) return { formError: "Choose a CSV file to upload." };
  const invalid = importFileError(file);
  if (invalid !== null) return { formError: invalid };

  const forward = new FormData();
  forward.set("file", file, file.name);

  let importId: string;
  try {
    const job = await createImport(id.data, forward);
    importId = job.id;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return {
      formError: error.detail ?? "The import could not be started. Please try again.",
      ...(error.requestId === undefined ? {} : { requestId: error.requestId }),
    };
  }
  redirect(`/app/imports/${importId}?notice=created`);
}

/** Asks the API for the 60-second signed report URL, then sends the browser there. */
export async function downloadRejectReport(orgId: string, importId: string): Promise<void> {
  const ids = z.tuple([z.uuid(), z.uuid()]).safeParse([orgId, importId]);
  if (!ids.success) redirect("/app/imports");

  let url: string;
  try {
    url = (await getRejectReport(ids.data[0], ids.data[1])).url;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    redirect(`/app/imports/${ids.data[1]}?download=failed`);
  }
  redirect(url);
}
