import "server-only";
import { cache } from "react";
import type { Member } from "@atlas/contracts";
import { listMembers } from "@/features/members/api";
import { createClient } from "@/lib/supabase/server";

/** The org's members (first page, max size), for owner filters and selects. Once per request. */
export const listOrgMembers = cache(async (orgId: string): Promise<Member[]> => {
  const page = await listMembers(orgId, undefined, 100);
  return page.items;
});

/** The signed-in user's id from the verified session claims; `null` when signed out. */
export const getSignedInUserId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub ?? null;
});
