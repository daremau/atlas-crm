import { Injectable } from "@nestjs/common";
import type { PostgrestError } from "@supabase/supabase-js";
import { PinoLogger } from "nestjs-pino";
import { dashboardSchema } from "@atlas/contracts";
import type { Dashboard } from "@atlas/contracts";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

/**
 * Dashboard reads (CRM-032, D-075). One `get_dashboard` call through the caller's user-scoped
 * client: the function is `security invoker`, so RLS applies to every inner select exactly as if
 * the caller had queried the tables. The row is validated against the contract before it is
 * returned; an unexpected shape becomes a 502, never a leak.
 */
@Injectable()
export class DashboardRepository {
  constructor(private readonly logger: PinoLogger) {}

  async get(client: UserSupabaseClient, orgId: string): Promise<Dashboard> {
    const { data, error } = await client.rpc("get_dashboard", { p_org_id: orgId }).single();
    if (error) throw this.mapError(error);
    const parsed = dashboardSchema.safeParse({
      openValue: data.open_value,
      wonRevenue: data.won_revenue,
      closingThisMonth: data.closing_this_month,
      overdueTasks: data.overdue_tasks,
      dealsByStage: data.deals_by_stage,
      revenueByMonth: data.revenue_by_month,
      recentDeals: data.recent_deals,
      tasksDueSoon: data.tasks_due_soon,
    });
    if (!parsed.success) {
      throw new DomainError("INTERNAL_ERROR", {
        detail: "The dashboard returned an unexpected answer.",
      });
    }
    return parsed.data;
  }

  private mapError(error: PostgrestError): DomainError {
    return mapPostgrestError(error, this.logger, "dashboard.get");
  }
}
