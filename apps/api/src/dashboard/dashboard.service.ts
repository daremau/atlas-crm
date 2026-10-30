import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { Dashboard } from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { DashboardRepository } from "./dashboard.repository.js";

/**
 * Dashboard application logic (CRM-032). Authorization is already done by the guards
 * (`organization.read`, held by every role); the service owns the logging. It never builds HTTP
 * responses, and no amount or description is ever logged.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly dashboard: DashboardRepository,
    private readonly logger: PinoLogger,
  ) {}

  async get(user: RequestUser, orgId: string): Promise<Dashboard> {
    const result = await this.dashboard.get(this.supabase.forUser(user), orgId);
    this.logger.debug(
      {
        operation: "dashboard.get",
        organizationId: orgId,
        userId: user.id,
        closingThisMonth: result.closingThisMonth,
        overdueTasks: result.overdueTasks,
      },
      "Dashboard loaded",
    );
    return result;
  }
}
