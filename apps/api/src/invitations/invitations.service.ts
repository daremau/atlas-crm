import { Inject, Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { ApiConfig } from "@atlas/config";
import type {
  AcceptInvitationResponse,
  CreateInvitationRequest,
  CreateInvitationResponse,
  Invitation,
  InvitationPreview,
  Page,
  PageQuery,
} from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeCreatedAtIdCursor, encodeCreatedAtIdCursor } from "../common/pagination/cursor.js";
import { API_CONFIG } from "../config/config.tokens.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { InvitationsRepository } from "./invitations.repository.js";
import type { InvitationRecord } from "./invitations.repository.js";
import { generateInvitationToken, hashInvitationToken } from "./token.js";

function toInvitation(record: InvitationRecord, now: Date): Invitation {
  return {
    id: record.id,
    email: record.email,
    role: record.role,
    invitedBy: record.invitedBy,
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
    status: new Date(record.expiresAt) <= now ? "expired" : "pending",
  };
}

/** Fixed detail strings only: nothing about the token or the invited address is ever echoed. */
function notFound(): DomainError {
  return new DomainError("INVITATION_NOT_FOUND", { detail: "Invitation not found." });
}

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    private readonly supabase: SupabaseClientFactory,
    private readonly invitations: InvitationsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async create(
    user: RequestUser,
    orgId: string,
    input: CreateInvitationRequest,
  ): Promise<CreateInvitationResponse> {
    const startedAt = performance.now();
    const { token, tokenHash } = generateInvitationToken();
    const record = await this.invitations.create(
      this.supabase.forUser(user),
      orgId,
      input.email,
      input.role,
      tokenHash,
    );
    // The token is in the query string of a WEB-origin URL, never an API URL (D-036).
    const acceptUrl = new URL("/invite", this.config.webOrigin);
    acceptUrl.searchParams.set("token", token);

    this.logger.info(
      {
        operation: "invitation.create",
        organizationId: orgId,
        userId: user.id,
        invitationId: record.id,
        role: record.role,
        // Domain only: the local part is personal data, and the token/hash are never logged.
        emailDomain: input.email.slice(input.email.lastIndexOf("@") + 1),
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Invitation created",
    );
    return { invitation: toInvitation(record, new Date()), acceptUrl: acceptUrl.toString() };
  }

  async list(user: RequestUser, orgId: string, query: PageQuery): Promise<Page<Invitation>> {
    const after = query.cursor === undefined ? undefined : decodeCreatedAtIdCursor(query.cursor);
    // One extra row tells us whether another page exists.
    const rows = await this.invitations.listPending(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      after,
    );
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeCreatedAtIdCursor({ createdAt: last.createdAtRaw, id: last.id })
        : null;
    const now = new Date();
    return { items: pageRows.map((row) => toInvitation(row, now)), nextCursor };
  }

  async revoke(user: RequestUser, orgId: string, invitationId: string): Promise<void> {
    const startedAt = performance.now();
    await this.invitations.revoke(this.supabase.forUser(user), orgId, invitationId);
    this.logger.info(
      {
        operation: "invitation.revoke",
        organizationId: orgId,
        userId: user.id,
        invitationId,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Invitation revoked",
    );
  }

  async preview(user: RequestUser, token: string): Promise<InvitationPreview> {
    const preview = await this.invitations.preview(
      this.supabase.forUser(user),
      hashInvitationToken(token),
    );
    if (preview === null) throw notFound();
    return preview;
  }

  async accept(user: RequestUser, token: string): Promise<AcceptInvitationResponse> {
    const startedAt = performance.now();
    const result = await this.invitations.accept(
      this.supabase.forUser(user),
      hashInvitationToken(token),
    );
    this.logger.info(
      {
        operation: "invitation.accept",
        organizationId: result.organizationId,
        userId: user.id,
        invitationRole: result.role,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Invitation accepted",
    );
    return result;
  }
}
