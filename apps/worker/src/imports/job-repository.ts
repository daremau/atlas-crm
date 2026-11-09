import type { SupabaseClient } from "@supabase/supabase-js";
import type { Readable } from "node:stream";
import { IMPORT_STATUSES } from "@atlas/contracts";
import type { ImportContactRow, ImportStatus } from "@atlas/contracts";
import type { Database } from "@atlas/database-types";
import { IMPORT_BUCKET } from "./storage.js";

/** The columns the worker needs; `storage_path` is generated and never client-supplied. */
export interface ImportJobRecord {
  id: string;
  organizationId: string;
  status: ImportStatus;
  storagePath: string;
  filename: string;
}

const SELECT = "id, organization_id, status, storage_path, filename" as const;

/**
 * Import-job access for the worker (CRM-041, D-009). Every statement filters on BOTH the
 * envelope's `organization_id` and the import id: the service role bypasses RLS, so the explicit
 * tenant predicate is the only protection. The API owns creation; the worker owns progress.
 */
export class ImportJobRepository {
  constructor(private readonly client: SupabaseClient<Database>) {}

  async find(organizationId: string, importId: string): Promise<ImportJobRecord | null> {
    const { data, error } = await this.client
      .from("import_jobs")
      .select(SELECT)
      .eq("organization_id", organizationId)
      .eq("id", importId)
      .maybeSingle();
    if (error) throw new Error(`Failed to read import job: ${error.message}`);
    if (data === null) return null;
    const status = IMPORT_STATUSES.find((candidate) => candidate === data.status);
    if (status === undefined || data.storage_path === null) {
      throw new Error(`Import job ${data.id} has an unexpected shape`);
    }
    return {
      id: data.id,
      organizationId: data.organization_id,
      status,
      storagePath: data.storage_path,
      filename: data.filename,
    };
  }

  /** PENDING → PROCESSING with the first start timestamp; a redelivery leaves `started_at` alone. */
  async markProcessing(organizationId: string, importId: string): Promise<void> {
    const { error } = await this.client
      .from("import_jobs")
      .update({ status: "PROCESSING", started_at: new Date().toISOString() })
      .eq("organization_id", organizationId)
      .eq("id", importId)
      .eq("status", "PENDING");
    if (error) throw new Error(`Failed to mark import processing: ${error.message}`);
  }

  /** Cumulative progress while streaming; `total_rows` is only known at completion (CRM-045). */
  async updateProgress(
    organizationId: string,
    importId: string,
    progress: { rows: number; failed: number; successful: number },
  ): Promise<void> {
    const { error } = await this.client
      .from("import_jobs")
      .update({
        processed_rows: progress.rows,
        failed_rows: progress.failed,
        successful_rows: progress.successful,
      })
      .eq("organization_id", organizationId)
      .eq("id", importId);
    if (error) throw new Error(`Failed to update import progress: ${error.message}`);
  }

  /** Final state: also fixes `total_rows`, the reject path and `completed_at` (CRM-045/046). */
  async markCompleted(
    organizationId: string,
    importId: string,
    progress: {
      rows: number;
      failed: number;
      successful: number;
      rejectPath: string | null;
    },
  ): Promise<void> {
    const { error } = await this.client
      .from("import_jobs")
      .update({
        status: "COMPLETED",
        total_rows: progress.rows,
        processed_rows: progress.rows,
        failed_rows: progress.failed,
        successful_rows: progress.successful,
        reject_path: progress.rejectPath,
        completed_at: new Date().toISOString(),
      })
      .eq("organization_id", organizationId)
      .eq("id", importId);
    if (error) throw new Error(`Failed to complete the import: ${error.message}`);
  }

  /** Streams the reject report to the job's private folder (CRM-046); overwrites on retry. */
  async uploadRejectReport(
    organizationId: string,
    importId: string,
    body: Readable,
  ): Promise<void> {
    const { error } = await this.client.storage
      .from(IMPORT_BUCKET)
      .upload(rejectReportPath(organizationId, importId), body, {
        contentType: "text/csv",
        upsert: true,
        duplex: "half",
      });
    if (error) throw new Error(`Failed to upload the reject report: ${error.message}`);
  }

  /** Best-effort cleanup after a malformed file aborted a partially written report. */
  async removeRejectReport(organizationId: string, importId: string): Promise<void> {
    const { error } = await this.client.storage
      .from(IMPORT_BUCKET)
      .remove([rejectReportPath(organizationId, importId)]);
    if (error) throw new Error(`Failed to remove the reject report: ${error.message}`);
  }

  /**
   * Persists one accepted batch (CRM-044): one RPC for the whole batch. Contacts are inserted with
   * `on conflict` against the active-email unique index, so retrying a batch inserts nothing new;
   * `skipped` counts those rows. Companies are linked or created by name inside the same statement.
   */
  async insertBatch(
    organizationId: string,
    importId: string,
    rows: ImportContactRow[],
  ): Promise<{ inserted: number; skipped: number }> {
    if (rows.length === 0) return { inserted: 0, skipped: 0 };
    const payload = rows.map((row) => ({
      first_name: row.firstName,
      last_name: row.lastName,
      email: row.email,
      phone: row.phone,
      job_title: row.jobTitle,
      company_name: row.companyName,
    }));
    const { data, error } = await this.client.rpc("insert_import_contacts", {
      p_org_id: organizationId,
      p_import_id: importId,
      p_rows: payload,
    });
    if (error) throw new Error(`Failed to insert an import batch: ${error.message}`);
    const result = data[0];
    return { inserted: result?.inserted ?? 0, skipped: result?.skipped ?? 0 };
  }

  /**
   * Emails from this batch that already exist among the organization's ACTIVE contacts (CRM-043).
   * One RPC per batch; the SQL follows D-048's partial unique index (archived rows never block).
   */
  async findExistingEmails(organizationId: string, emails: string[]): Promise<Set<string>> {
    if (emails.length === 0) return new Set();
    const { data, error } = await this.client.rpc("find_import_duplicates", {
      p_org_id: organizationId,
      p_emails: emails,
    });
    if (error) throw new Error(`Failed to look up duplicate emails: ${error.message}`);
    return new Set(data.map((row) => row.normalized_email));
  }

  async markFailed(organizationId: string, importId: string, message: string): Promise<void> {
    const { error } = await this.client
      .from("import_jobs")
      .update({
        status: "FAILED",
        error: message.slice(0, 2000),
        completed_at: new Date().toISOString(),
      })
      .eq("organization_id", organizationId)
      .eq("id", importId);
    if (error) throw new Error(`Failed to mark import failed: ${error.message}`);
  }
}

/** The only location a reject report may live (the `import_jobs.reject_path` check enforces it). */
export function rejectReportPath(organizationId: string, importId: string): string {
  return `${organizationId}/imports/${importId}/rejected-rows.csv`;
}
