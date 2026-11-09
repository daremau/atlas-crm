import type { SupabaseClient } from "@supabase/supabase-js";
import { IMPORT_STATUSES } from "@atlas/contracts";
import type { ImportStatus } from "@atlas/contracts";
import type { Database } from "@atlas/database-types";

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

  /** Records the parsed and rejected row counts; completion arrives with persistence (CRM-044/045). */
  async updateProgress(
    organizationId: string,
    importId: string,
    progress: { rows: number; failed: number },
  ): Promise<void> {
    const { error } = await this.client
      .from("import_jobs")
      .update({
        total_rows: progress.rows,
        processed_rows: progress.rows,
        failed_rows: progress.failed,
      })
      .eq("organization_id", organizationId)
      .eq("id", importId);
    if (error) throw new Error(`Failed to update import progress: ${error.message}`);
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
