import { Inject, Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { IMPORT_JOB_TYPE, importJobPayloadSchema, jobEnvelopeSchema } from "@atlas/contracts";
import type {
  ImportJob,
  ImportJobPage,
  ImportListQuery,
  ImportRejectReport,
} from "@atlas/contracts";
import { JOB_QUEUE } from "@atlas/queue";
import type { JobQueue } from "@atlas/queue";
import { currentTraceparent, withSpan } from "@atlas/tracing";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeCreatedAtIdCursor, encodeCreatedAtIdCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { validateImportFile } from "./file.js";
import type { UploadedFileLike } from "./file.js";
import { ImportsRepository } from "./imports.repository.js";

/**
 * Import application logic (CRM-040). The issue's order is record → Storage → queue; a failure in
 * either remote step marks the record FAILED through the definer RPC, so the user never sees a
 * PENDING ghost with no file and no job. The queue envelope is the full contract envelope
 * (`jobId = import id`, so a redelivery is idempotent for the worker).
 */
@Injectable()
export class ImportsService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly imports: ImportsRepository,
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    private readonly logger: PinoLogger,
  ) {}

  async create(
    user: RequestUser,
    orgId: string,
    requestId: string,
    file: UploadedFileLike | undefined,
  ): Promise<ImportJob> {
    return withSpan("imports.create", { organizationId: orgId }, async () => {
      const traceparent = currentTraceparent();
      return this.createInner(user, orgId, requestId, file, traceparent ?? null);
    });
  }

  private async createInner(
    user: RequestUser,
    orgId: string,
    requestId: string,
    file: UploadedFileLike | undefined,
    traceparent: string | null,
  ): Promise<ImportJob> {
    const validated = validateImportFile(file);
    const client = this.supabase.forUser(user);
    const record = await this.imports.create(client, orgId, validated.filename);
    const importId = record.job.id;

    try {
      await this.imports.upload(client, record.storagePath, validated.bytes);
      const envelope = jobEnvelopeSchema.parse({
        jobId: importId,
        requestId,
        organizationId: orgId,
        type: IMPORT_JOB_TYPE,
        payload: importJobPayloadSchema.parse({ importId }),
        createdAt: new Date().toISOString(),
        ...(traceparent === null ? {} : { traceparent }),
      });
      await this.queue.publish("imports", envelope);
    } catch (error) {
      this.logger.error(
        {
          operation: "imports.create",
          organizationId: orgId,
          userId: user.id,
          importId,
          bytes: validated.bytes.length,
          err: error,
        },
        "Import could not be started",
      );
      try {
        await this.imports.fail(
          client,
          orgId,
          importId,
          "The import could not be started. Upload it again.",
        );
      } catch (markError) {
        // The original failure is the one to report; this only means a PENDING row will remain.
        this.logger.error(
          { operation: "imports.create", organizationId: orgId, importId, err: markError },
          "Failed to mark an unstartable import as failed",
        );
      }
      throw new DomainError("IMPORT_START_FAILED", {
        detail: "The import could not be started. Try again.",
        cause: error,
      });
    }

    this.logger.info(
      {
        operation: "imports.create",
        organizationId: orgId,
        userId: user.id,
        importId,
        bytes: validated.bytes.length,
      },
      "Import created",
    );
    return record.job;
  }

  async get(user: RequestUser, orgId: string, importId: string): Promise<ImportJob> {
    const record = await this.imports.findById(this.supabase.forUser(user), orgId, importId);
    if (record === null) {
      throw new DomainError("NOT_FOUND", { detail: "Import not found." });
    }
    this.logger.debug(
      { operation: "imports.get", organizationId: orgId, userId: user.id, importId },
      "Import read",
    );
    return record.job;
  }

  async rejectReport(
    user: RequestUser,
    orgId: string,
    importId: string,
  ): Promise<ImportRejectReport> {
    const record = await this.imports.findById(this.supabase.forUser(user), orgId, importId);
    const rejectPath = record?.job.rejectPath ?? null;
    if (rejectPath === null) {
      throw new DomainError("NOT_FOUND", {
        detail: "This import has no reject report.",
      });
    }
    const signed = await this.imports.signRejectReport(this.supabase.forUser(user), rejectPath);
    if (signed === null) {
      throw new DomainError("NOT_FOUND", {
        detail: "This import has no reject report.",
      });
    }
    this.logger.info(
      { operation: "imports.rejectReport", organizationId: orgId, userId: user.id, importId },
      "Reject report signed",
    );
    return signed;
  }

  async list(user: RequestUser, orgId: string, query: ImportListQuery): Promise<ImportJobPage> {
    const after = query.cursor === undefined ? undefined : decodeCreatedAtIdCursor(query.cursor);
    // One extra row tells us whether another page exists.
    const rows = await this.imports.list(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      after,
    );
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeCreatedAtIdCursor({ createdAt: last.createdAtRaw, id: last.job.id })
        : null;
    this.logger.debug(
      {
        operation: "imports.list",
        organizationId: orgId,
        userId: user.id,
        limit: query.limit,
        count: pageRows.length,
      },
      "Imports listed",
    );
    return { items: pageRows.map((row) => row.job), nextCursor };
  }
}
