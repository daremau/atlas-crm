"use client";

import { useActionState, useState } from "react";
import type { SyntheticEvent } from "react";
import { Button } from "@/components/ui/button";
import { uploadImport } from "./actions";
import { INITIAL_IMPORT_UPLOAD_STATE, importFileError } from "./format";
import type { ImportUploadState } from "./format";

/**
 * Upload form (CRM-047). The file input is labelled and described; the client checks extension,
 * size and MIME for immediate feedback, and the Server Action + API repeat every rule.
 */
export function ImportUploadForm({ orgId }: { orgId: string }) {
  const [state, formAction, pending] = useActionState<ImportUploadState, FormData>(
    uploadImport.bind(null, orgId),
    INITIAL_IMPORT_UPLOAD_STATE,
  );
  const [clientError, setClientError] = useState<string | null>(null);

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    const file = new FormData(event.currentTarget).get("file");
    const error = file instanceof File ? importFileError(file) : "Choose a CSV file to upload.";
    setClientError(error);
    if (error !== null) event.preventDefault();
  }

  const error = clientError ?? state.formError ?? null;

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
        <label htmlFor="import-file" className="text-sm font-medium">
          CSV file
        </label>
        <input
          id="import-file"
          name="file"
          type="file"
          accept=".csv,text/csv,application/csv,application/vnd.ms-excel,text/plain"
          required
          aria-describedby="import-file-hint"
          aria-invalid={error !== null}
          className="block w-full min-h-11 cursor-pointer rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:font-medium focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <p id="import-file-hint" className="text-sm text-muted-foreground">
          A comma-separated file with a header row. Up to 10 MB; the first_name, last_name, email,
          phone, job_title and company_name columns (or their documented aliases) are read. The
          email column is required.
        </p>
      </div>

      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {error}
          {state.requestId === undefined ? "" : ` (Reference: ${state.requestId})`}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Starting…" : "Start import"}
        </Button>
        <p className="text-sm text-muted-foreground">
          You can leave this page; the import runs in the background.
        </p>
      </div>
    </form>
  );
}
