import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { DEFAULT_CURRENCY, can, canWriteOwned, capabilitiesFor } from "@atlas/contracts";
import { currentTraceparent, withSpan } from "@atlas/tracing";
import type {
  ArchiveDealRequest,
  Capability,
  CreateDealRequest,
  Deal,
  DealListQuery,
  DealSort,
  MoveDealRequest,
  Page,
  Role,
  UpdateDealRequest,
} from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeSortedCursor, encodeSortedCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { DealsRepository } from "./deals.repository.js";
import type { DealListFilters, DealRecord, DealWrite } from "./deals.repository.js";

const SORT_COLUMN = {
  name: "name",
  createdAt: "created_at",
  updatedAt: "updated_at",
  value: "value",
} as const satisfies Record<DealSort, DealListFilters["sort"]>;

/** Own vs all (D-054): the pair of capabilities `canWriteOwned` decides between. */
const WRITE = { all: "deals.write.all", own: "deals.write.own" } as const satisfies Record<
  "all" | "own",
  Capability
>;

/** The value the keyset compares on, taken from the row at full database precision. */
function sortValue(record: DealRecord, sort: DealSort): string {
  switch (sort) {
    case "name":
      return record.deal.name;
    case "value":
      // Exact decimal text; the database casts it back to numeric for the comparison.
      return record.deal.value;
    case "createdAt":
      return record.createdAtRaw;
    case "updatedAt":
      return record.updatedAtRaw;
  }
}

function notFound(): DomainError {
  return new DomainError("NOT_FOUND", { detail: "Deal not found." });
}

function forbidden(detail: string, path?: string): DomainError {
  return new DomainError("FORBIDDEN", {
    detail,
    ...(path === undefined ? {} : { errors: [{ path, message: detail }] }),
  });
}

/**
 * Deals application logic. The guards admit callers holding `deals.write.all` OR
 * `deals.write.own` (D-054); this service then applies the ownership rule on the LOADED deal
 * (`canWriteOwned`), so a sales rep can only change their own. RLS repeats the rule. Defaults, cursor rules
 * and logging live here too. It never builds HTTP responses, and it never touches the amount: money
 * stays the validated decimal string from the contract all the way to the database (D-053).
 */
@Injectable()
export class DealsService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly deals: DealsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(user: RequestUser, orgId: string, query: DealListQuery): Promise<Page<Deal>> {
    const cursor = query.cursor === undefined ? undefined : decodeSortedCursor(query.cursor);
    // A cursor is a position in ONE ordering. Replaying it under another sort/dir would silently
    // skip or repeat rows, so it is a client error.
    if (cursor !== undefined && (cursor.sort !== query.sort || cursor.dir !== query.dir)) {
      throw new DomainError("VALIDATION_FAILED", {
        detail: "This cursor belongs to a different sort order.",
        errors: [{ path: "cursor", message: "This cursor belongs to a different sort order." }],
      });
    }
    const filters: DealListFilters = {
      sort: SORT_COLUMN[query.sort],
      dir: query.dir,
      after: cursor === undefined ? undefined : { value: cursor.value, id: cursor.id },
      pipelineId: query.pipelineId,
      stageId: query.stageId,
      status: query.status,
      ownerId: query.ownerId,
      companyId: query.companyId,
      contactId: query.contactId,
      archived: query.archived,
      q: query.q,
      minValue: query.minValue,
      maxValue: query.maxValue,
      closeFrom: query.closeFrom,
      closeTo: query.closeTo,
    };
    // One extra row tells us whether another page exists.
    const rows = await this.deals.list(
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
            id: last.deal.id,
          })
        : null;
    return { items: pageRows.map((row) => row.deal), nextCursor };
  }

  async get(user: RequestUser, orgId: string, dealId: string): Promise<Deal> {
    const record = await this.deals.findById(this.supabase.forUser(user), orgId, dealId);
    if (record === null) throw notFound();
    return record.deal;
  }

  async create(
    user: RequestUser,
    orgId: string,
    role: Role,
    input: CreateDealRequest,
  ): Promise<Deal> {
    const startedAt = performance.now();
    // The creator owns the deal unless the request says otherwise (null = unowned).
    const ownerId = input.ownerId === undefined ? user.id : input.ownerId;
    // Callers with only `deals.write.own` may create deals owned by themselves, nobody else
    // (and not an unowned one: they could never edit it afterwards).
    if (!can(capabilitiesFor(role), WRITE.all) && ownerId !== user.id) {
      throw forbidden("You can only create deals that you own.", "ownerId");
    }
    const client = this.supabase.forUser(user);
    const placement = await this.deals.resolvePlacement(client, orgId, {
      pipelineId: input.pipelineId,
      stageId: input.stageId,
    });
    const values: DealWrite = {
      owner_id: ownerId,
      currency: input.currency ?? DEFAULT_CURRENCY,
      ...toWrite(input),
    };
    const record = await this.deals.create(client, orgId, values, placement);
    this.logOperation("deal.create", user, orgId, record.deal.id, startedAt);
    return record.deal;
  }

  async update(
    user: RequestUser,
    orgId: string,
    role: Role,
    dealId: string,
    input: UpdateDealRequest,
  ): Promise<Deal> {
    const startedAt = performance.now();
    const client = this.supabase.forUser(user);
    const current = await this.deals.findById(client, orgId, dealId);
    if (current === null) throw notFound();
    const capabilities = capabilitiesFor(role);
    this.assertCanWrite(capabilities, current, user);
    // A rep cannot hand their deal to someone else, or clear the owner (they would lose it).
    if (!can(capabilities, WRITE.all) && input.ownerId !== undefined && input.ownerId !== user.id) {
      throw forbidden("You can only keep deals that you own assigned to yourself.", "ownerId");
    }
    const record = await this.deals.update(
      client,
      orgId,
      dealId,
      input.expectedVersion,
      toWrite(input),
    );
    this.logOperation("deal.update", user, orgId, dealId, startedAt);
    return record.deal;
  }

  /**
   * Moves a deal to another stage of its pipeline (CRM-024). Deliberately thin: the RPC is
   * authoritative for membership, ownership, archive state, stage membership and the version check
   * (one round trip, no TOCTOU), and writes history, audit and outbox rows atomically (D-057).
   * The span (CRM-063) parents the whole move; its trace id travels to the worker through the
   * outbox row (D-104).
   */
  async move(
    user: RequestUser,
    orgId: string,
    dealId: string,
    input: MoveDealRequest,
    requestId: string,
  ): Promise<Deal> {
    return withSpan(
      "deals.move",
      { organizationId: orgId, dealId, toStageId: input.stageId },
      async () => {
        const startedAt = performance.now();
        const { record, fromStageId, moved } = await this.deals.moveToStage(
          this.supabase.forUser(user),
          orgId,
          dealId,
          input.stageId,
          input.expectedVersion,
          requestId,
          currentTraceparent() ?? null,
        );
        // Ids only: never the value or the description (D-053).
        this.logger.info(
          {
            operation: "deals.move",
            organizationId: orgId,
            userId: user.id,
            dealId,
            fromStageId,
            toStageId: input.stageId,
            moved,
            durationMs: Math.round(performance.now() - startedAt),
          },
          "Deal moved",
        );
        return record.deal;
      },
    );
  }

  /**
   * Archive is a soft delete. Archiving an already archived deal is idempotent: it returns the
   * current record unchanged (200, no version bump) whatever `expectedVersion` says, because the
   * requested end state already holds. Otherwise it is a normal version-checked update.
   */
  archive(
    user: RequestUser,
    orgId: string,
    role: Role,
    dealId: string,
    input: ArchiveDealRequest,
  ): Promise<Deal> {
    return this.setArchived(user, orgId, role, dealId, input, true);
  }

  /** Mirror of {@link archive}: unarchiving an active deal is an idempotent no-op. */
  unarchive(
    user: RequestUser,
    orgId: string,
    role: Role,
    dealId: string,
    input: ArchiveDealRequest,
  ): Promise<Deal> {
    return this.setArchived(user, orgId, role, dealId, input, false);
  }

  private async setArchived(
    user: RequestUser,
    orgId: string,
    role: Role,
    dealId: string,
    input: ArchiveDealRequest,
    archived: boolean,
  ): Promise<Deal> {
    const startedAt = performance.now();
    const client = this.supabase.forUser(user);
    const current = await this.deals.findById(client, orgId, dealId);
    if (current === null) throw notFound();
    this.assertCanWrite(capabilitiesFor(role), current, user);
    if ((current.deal.archivedAt !== null) === archived) return current.deal;

    const record = await this.deals.update(client, orgId, dealId, input.expectedVersion, {
      archived_at: archived ? new Date().toISOString() : null,
    });
    this.logOperation(archived ? "deal.archive" : "deal.unarchive", user, orgId, dealId, startedAt);
    return record.deal;
  }

  /** `deals.write.all`, or `deals.write.own` on a deal the caller owns (D-054); else 403. */
  private assertCanWrite(
    capabilities: readonly Capability[],
    current: DealRecord,
    user: RequestUser,
  ): void {
    if (!canWriteOwned(capabilities, WRITE, current.deal.ownerId, user.id)) {
      throw forbidden("You can only change deals that you own.");
    }
  }

  /** Only ids and the operation are logged: never the value or the description (D-053). */
  private logOperation(
    operation: string,
    user: RequestUser,
    orgId: string,
    dealId: string,
    startedAt: number,
  ): void {
    this.logger.info(
      {
        operation,
        organizationId: orgId,
        userId: user.id,
        dealId,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Deal changed",
    );
  }
}

/**
 * Request fields -> database columns. Only keys the client actually sent are copied (an omitted
 * key means "unchanged"; `null` means "clear"), and `expectedVersion`, `pipelineId` and `stageId`
 * are never plain columns.
 */
function toWrite(input: Omit<UpdateDealRequest, "expectedVersion"> | CreateDealRequest): DealWrite {
  const write: DealWrite = {};
  if (input.name !== undefined) write.name = input.name;
  if (input.description !== undefined) write.description = input.description;
  if (input.value !== undefined) write.value = input.value;
  if (input.currency !== undefined) write.currency = input.currency;
  if (input.expectedCloseDate !== undefined) write.expected_close_date = input.expectedCloseDate;
  if (input.companyId !== undefined) write.company_id = input.companyId;
  if (input.primaryContactId !== undefined) write.primary_contact_id = input.primaryContactId;
  if (input.ownerId !== undefined) write.owner_id = input.ownerId;
  return write;
}
