import "server-only";
import { dashboardSchema } from "@atlas/contracts";
import type { Dashboard } from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";

const dashboardPath = (orgId: string) =>
  `/api/v1/organizations/${encodeURIComponent(orgId)}/dashboard`;

/** The whole dashboard in one round trip (D-075): every figure is computed in SQL. */
export async function getDashboard(orgId: string): Promise<Dashboard> {
  return apiFetch(dashboardPath(orgId), { schema: dashboardSchema });
}
