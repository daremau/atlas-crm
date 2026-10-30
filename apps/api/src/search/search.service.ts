import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { GlobalSearchQuery, GlobalSearchResponse } from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { escapeLikePattern, SearchRepository } from "./search.repository.js";

/**
 * Global-search application logic (CRM-030). Authorization is already done by the guards
 * (`organization.read`, held by every role); the service owns the fan-out over the three
 * domain tables and the logging. It never builds HTTP responses, and the query text itself is
 * never logged (only per-group counts).
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly searchRepository: SearchRepository,
    private readonly logger: PinoLogger,
  ) {}

  async search(
    user: RequestUser,
    orgId: string,
    query: GlobalSearchQuery,
  ): Promise<GlobalSearchResponse> {
    const client = this.supabase.forUser(user);
    const pattern = escapeLikePattern(query.q);
    const [companies, contacts, deals] = await Promise.all([
      this.searchRepository.searchCompanies(client, orgId, pattern, query.limit),
      this.searchRepository.searchContacts(client, orgId, pattern, query.limit),
      this.searchRepository.searchDeals(client, orgId, pattern, query.limit),
    ]);
    this.logger.debug(
      {
        operation: "search.global",
        organizationId: orgId,
        userId: user.id,
        limit: query.limit,
        companies: companies.length,
        contacts: contacts.length,
        deals: deals.length,
      },
      "Global search completed",
    );
    return { companies, contacts, deals };
  }
}
