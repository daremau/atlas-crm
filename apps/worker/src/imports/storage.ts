import { Readable } from "node:stream";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";

/**
 * Streaming download for imports (CRM-041). The Supabase JS `download()` helper buffers the whole
 * body, which would defeat the parser's bounded memory, so the worker signs a short-lived URL and
 * hands `fetch`'s response body to the parser as it arrives. The URL is a credential: never log it.
 */
export const IMPORT_BUCKET = "crm-imports";
export const IMPORT_SIGNED_URL_TTL_SECONDS = 120;

/** The job/object pair is gone (org or import deleted): retrying cannot help. */
export class ImportFileMissingError extends Error {
  override readonly name = "ImportFileMissingError";
}

export async function openImportCsv(
  client: Pick<SupabaseClient<Database>, "storage">,
  storagePath: string,
): Promise<Readable> {
  const { data, error } = await client.storage
    .from(IMPORT_BUCKET)
    .createSignedUrl(storagePath, IMPORT_SIGNED_URL_TTL_SECONDS);
  if (error !== null) {
    // Signing a missing object fails inside Storage with a 404, before any fetch happens.
    if (error.statusCode === "404") {
      throw new ImportFileMissingError("The uploaded CSV is no longer in storage.");
    }
    throw new Error(`Could not sign the import object: ${error.message}`);
  }

  const response = await fetch(data.signedUrl);
  if (response.status === 404) {
    throw new ImportFileMissingError("The uploaded CSV is no longer in storage.");
  }
  if (!response.ok || response.body === null) {
    // 5xx/timeouts/network failures are transient: the handler lets BullMQ retry.
    throw new Error(`Could not download the import object: HTTP ${String(response.status)}`);
  }
  return Readable.fromWeb(response.body);
}
