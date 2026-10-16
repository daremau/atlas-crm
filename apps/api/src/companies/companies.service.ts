import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type {
  ArchiveCompanyRequest,
  Company,
  CompanyListQuery,
  CompanySort,
  CreateCompanyRequest,
  Page,
  UpdateCompanyRequest,
} from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeSortedCursor, encodeSortedCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { CompaniesRepository } from "./companies.repository.js";
import type { CompanyListFilters, CompanyRecord, CompanyWrite } from "./companies.repository.js";

const SORT_COLUMN = {
  name: "name",
  createdAt: "created_at",
  updatedAt: "updated_at",
} as const satisfies Record<CompanySort, CompanyListFilters["sort"]>;

/** The value the keyset compares on, taken from the row at full database precision. */
function sortValue(record: CompanyRecord, sort: CompanySort): string {
  if (sort === "name") return record.company.name;
  return sort === "createdAt" ? record.createdAtRaw : record.updatedAtRaw;
}

function notFound(): DomainError {
  return new DomainError("NOT_FOUND", { detail: "Company not found." });
}

/**
 * Companies application logic. Authorization is already done by the guards
 * (`companies.read` / `companies.write` held by every role today); the service owns defaults,
 * cursor rules and logging. It never builds HTTP responses.
 */
@Injectable()
export class CompaniesService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly companies: CompaniesRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(user: RequestUser, orgId: string, query: CompanyListQuery): Promise<Page<Company>> {
    const cursor = query.cursor === undefined ? undefined : decodeSortedCursor(query.cursor);
    // A cursor is a position in ONE ordering. Replaying it under another sort/dir would silently
    // skip or repeat rows, so it is a client error.
    if (cursor !== undefined && (cursor.sort !== query.sort || cursor.dir !== query.dir)) {
      throw new DomainError("VALIDATION_FAILED", {
        detail: "This cursor belongs to a different sort order.",
        errors: [{ path: "cursor", message: "This cursor belongs to a different sort order." }],
      });
    }
    const filters: CompanyListFilters = {
      sort: SORT_COLUMN[query.sort],
      dir: query.dir,
      after: cursor === undefined ? undefined : { value: cursor.value, id: cursor.id },
      ownerId: query.ownerId,
      industry: query.industry,
      archived: query.archived,
      q: query.q,
    };
    // One extra row tells us whether another page exists.
    const rows = await this.companies.list(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      filters,
    );
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeSortedCursor({
            sort: query.sort,
            dir: query.dir,
            value: sortValue(last, query.sort),
            id: last.company.id,
          })
        : null;
    return { items: pageRows.map((row) => row.company), nextCursor };
  }

  async get(user: RequestUser, orgId: string, companyId: string): Promise<Company> {
    const record = await this.companies.findById(this.supabase.forUser(user), orgId, companyId);
    if (record === null) throw notFound();
    return record.company;
  }

  async create(user: RequestUser, orgId: string, input: CreateCompanyRequest): Promise<Company> {
    const startedAt = performance.now();
    const values: CompanyWrite & { name: string } = {
      name: input.name,
      // The creator owns the company unless the request says otherwise (null = unowned).
      owner_id: input.ownerId === undefined ? user.id : input.ownerId,
      ...toWrite(input),
    };
    const record = await this.companies.create(this.supabase.forUser(user), orgId, values);
    this.logOperation("company.create", user, orgId, record.company.id, startedAt);
    return record.company;
  }

  async update(
    user: RequestUser,
    orgId: string,
    companyId: string,
    input: UpdateCompanyRequest,
  ): Promise<Company> {
    const startedAt = performance.now();
    const record = await this.companies.update(
      this.supabase.forUser(user),
      orgId,
      companyId,
      input.expectedVersion,
      toWrite(input),
    );
    this.logOperation("company.update", user, orgId, companyId, startedAt);
    return record.company;
  }

  /**
   * Archive is a soft delete. Archiving an already archived company is idempotent: it returns the
   * current record unchanged (200, no version bump) whatever `expectedVersion` says, because the
   * requested end state already holds. Otherwise it is a normal version-checked update.
   */
  archive(
    user: RequestUser,
    orgId: string,
    companyId: string,
    input: ArchiveCompanyRequest,
  ): Promise<Company> {
    return this.setArchived(user, orgId, companyId, input, true);
  }

  /** Mirror of {@link archive}: unarchiving an active company is an idempotent no-op. */
  unarchive(
    user: RequestUser,
    orgId: string,
    companyId: string,
    input: ArchiveCompanyRequest,
  ): Promise<Company> {
    return this.setArchived(user, orgId, companyId, input, false);
  }

  private async setArchived(
    user: RequestUser,
    orgId: string,
    companyId: string,
    input: ArchiveCompanyRequest,
    archived: boolean,
  ): Promise<Company> {
    const startedAt = performance.now();
    const client = this.supabase.forUser(user);
    const current = await this.companies.findById(client, orgId, companyId);
    if (current === null) throw notFound();
    if ((current.company.archivedAt !== null) === archived) return current.company;

    const record = await this.companies.update(client, orgId, companyId, input.expectedVersion, {
      archived_at: archived ? new Date().toISOString() : null,
    });
    this.logOperation(
      archived ? "company.archive" : "company.unarchive",
      user,
      orgId,
      companyId,
      startedAt,
    );
    return record.company;
  }

  private logOperation(
    operation: string,
    user: RequestUser,
    orgId: string,
    companyId: string,
    startedAt: number,
  ): void {
    this.logger.info(
      {
        operation,
        organizationId: orgId,
        userId: user.id,
        companyId,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Company changed",
    );
  }
}

/**
 * Request fields -> database columns. Only keys the client actually sent are copied (an omitted
 * key means "unchanged"; `null` means "clear"), and `expectedVersion` is never a column.
 */
function toWrite(input: Omit<UpdateCompanyRequest, "expectedVersion"> | CreateCompanyRequest) {
  const write: CompanyWrite = {};
  if (input.name !== undefined) write.name = input.name;
  if (input.domain !== undefined) write.domain = input.domain;
  if (input.website !== undefined) write.website = input.website;
  if (input.phone !== undefined) write.phone = input.phone;
  if (input.industry !== undefined) write.industry = input.industry;
  if (input.description !== undefined) write.description = input.description;
  if (input.ownerId !== undefined) write.owner_id = input.ownerId;
  return write;
}
