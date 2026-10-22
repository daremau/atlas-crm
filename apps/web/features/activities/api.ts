import "server-only";
import { activityPageSchema, activitySchema } from "@atlas/contracts";
import type { Activity, CreateActivityRequest } from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";
import type { TimelineTarget } from "./links";

/** Entries per timeline page. */
export const TIMELINE_PAGE_SIZE = 20;

const activitiesPath = (orgId: string) =>
  `/api/v1/organizations/${encodeURIComponent(orgId)}/activities`;

export async function listActivities(orgId: string, target: TimelineTarget, cursor?: string) {
  const query = new URLSearchParams({ limit: String(TIMELINE_PAGE_SIZE) });
  if ("dealId" in target) query.set("dealId", target.dealId);
  else if ("companyId" in target) query.set("companyId", target.companyId);
  else query.set("contactId", target.contactId);
  if (cursor !== undefined) query.set("cursor", cursor);
  return apiFetch(`${activitiesPath(orgId)}?${query.toString()}`, { schema: activityPageSchema });
}

export async function createActivityRequest(
  orgId: string,
  body: CreateActivityRequest,
): Promise<Activity> {
  return apiFetch(activitiesPath(orgId), { method: "POST", body, schema: activitySchema });
}
