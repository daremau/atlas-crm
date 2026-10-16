import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type {
  ArchiveContactRequest,
  Contact,
  ContactListQuery,
  ContactSort,
  CreateContactRequest,
  Page,
  UpdateContactRequest,
} from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeSortedCursor, encodeSortedCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { ContactsRepository } from "./contacts.repository.js";
import type { ContactListFilters, ContactRecord, ContactWrite } from "./contacts.repository.js";

const SORT_COLUMN = {
  name: "name",
  createdAt: "created_at",
  updatedAt: "updated_at",
} as const satisfies Record<ContactSort, ContactListFilters["sort"]>;

/** The value the keyset compares on, taken from the row at full database precision. */
function sortValue(record: ContactRecord, sort: ContactSort): string {
  if (sort === "name") return record.contact.fullName;
  return sort === "createdAt" ? record.createdAtRaw : record.updatedAtRaw;
}

function notFound(): DomainError {
  return new DomainError("NOT_FOUND", { detail: "Contact not found." });
}

/**
 * Contacts application logic. Authorization is already done by the guards
 * (`contacts.read` / `contacts.write` held by every role today); the service owns defaults,
 * cursor rules and logging. It never builds HTTP responses.
 */
@Injectable()
export class ContactsService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly contacts: ContactsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(user: RequestUser, orgId: string, query: ContactListQuery): Promise<Page<Contact>> {
    const cursor = query.cursor === undefined ? undefined : decodeSortedCursor(query.cursor);
    // A cursor is a position in ONE ordering. Replaying it under another sort/dir would silently
    // skip or repeat rows, so it is a client error.
    if (cursor !== undefined && (cursor.sort !== query.sort || cursor.dir !== query.dir)) {
      throw new DomainError("VALIDATION_FAILED", {
        detail: "This cursor belongs to a different sort order.",
        errors: [{ path: "cursor", message: "This cursor belongs to a different sort order." }],
      });
    }
    const filters: ContactListFilters = {
      sort: SORT_COLUMN[query.sort],
      dir: query.dir,
      after: cursor === undefined ? undefined : { value: cursor.value, id: cursor.id },
      companyId: query.companyId,
      ownerId: query.ownerId,
      archived: query.archived,
      q: query.q,
    };
    // One extra row tells us whether another page exists.
    const rows = await this.contacts.list(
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
            id: last.contact.id,
          })
        : null;
    return { items: pageRows.map((row) => row.contact), nextCursor };
  }

  async get(user: RequestUser, orgId: string, contactId: string): Promise<Contact> {
    const record = await this.contacts.findById(this.supabase.forUser(user), orgId, contactId);
    if (record === null) throw notFound();
    return record.contact;
  }

  async create(user: RequestUser, orgId: string, input: CreateContactRequest): Promise<Contact> {
    const startedAt = performance.now();
    const values: ContactWrite = {
      // The creator owns the contact unless the request says otherwise (null = unowned).
      owner_id: input.ownerId === undefined ? user.id : input.ownerId,
      ...toWrite(input),
    };
    const record = await this.contacts.create(this.supabase.forUser(user), orgId, values);
    this.logOperation("contact.create", user, orgId, record.contact.id, startedAt);
    return record.contact;
  }

  async update(
    user: RequestUser,
    orgId: string,
    contactId: string,
    input: UpdateContactRequest,
  ): Promise<Contact> {
    const startedAt = performance.now();
    const record = await this.contacts.update(
      this.supabase.forUser(user),
      orgId,
      contactId,
      input.expectedVersion,
      toWrite(input),
    );
    this.logOperation("contact.update", user, orgId, contactId, startedAt);
    return record.contact;
  }

  /**
   * Archive is a soft delete. Archiving an already archived contact is idempotent: it returns the
   * current record unchanged (200, no version bump) whatever `expectedVersion` says, because the
   * requested end state already holds. Otherwise it is a normal version-checked update.
   */
  archive(
    user: RequestUser,
    orgId: string,
    contactId: string,
    input: ArchiveContactRequest,
  ): Promise<Contact> {
    return this.setArchived(user, orgId, contactId, input, true);
  }

  /** Mirror of {@link archive}: unarchiving an active contact is an idempotent no-op. */
  unarchive(
    user: RequestUser,
    orgId: string,
    contactId: string,
    input: ArchiveContactRequest,
  ): Promise<Contact> {
    return this.setArchived(user, orgId, contactId, input, false);
  }

  private async setArchived(
    user: RequestUser,
    orgId: string,
    contactId: string,
    input: ArchiveContactRequest,
    archived: boolean,
  ): Promise<Contact> {
    const startedAt = performance.now();
    const client = this.supabase.forUser(user);
    const current = await this.contacts.findById(client, orgId, contactId);
    if (current === null) throw notFound();
    if ((current.contact.archivedAt !== null) === archived) return current.contact;

    const record = await this.contacts.update(client, orgId, contactId, input.expectedVersion, {
      archived_at: archived ? new Date().toISOString() : null,
    });
    this.logOperation(
      archived ? "contact.archive" : "contact.unarchive",
      user,
      orgId,
      contactId,
      startedAt,
    );
    return record.contact;
  }

  private logOperation(
    operation: string,
    user: RequestUser,
    orgId: string,
    contactId: string,
    startedAt: number,
  ): void {
    this.logger.info(
      {
        operation,
        organizationId: orgId,
        userId: user.id,
        contactId,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Contact changed",
    );
  }
}

/**
 * Request fields -> database columns. Only keys the client actually sent are copied (an omitted
 * key means "unchanged"; `null` means "clear"), and `expectedVersion` is never a column.
 */
function toWrite(input: Omit<UpdateContactRequest, "expectedVersion"> | CreateContactRequest) {
  const write: ContactWrite = {};
  if (input.firstName !== undefined) write.first_name = input.firstName;
  if (input.lastName !== undefined) write.last_name = input.lastName;
  if (input.email !== undefined) write.email = input.email;
  if (input.phone !== undefined) write.phone = input.phone;
  if (input.jobTitle !== undefined) write.job_title = input.jobTitle;
  if (input.notes !== undefined) write.notes = input.notes;
  if (input.companyId !== undefined) write.company_id = input.companyId;
  if (input.ownerId !== undefined) write.owner_id = input.ownerId;
  return write;
}
