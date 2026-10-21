import "server-only";
import { cache } from "react";
import { pipelinePageSchema } from "@atlas/contracts";
import type { Pipeline } from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";

/**
 * The organization's pipelines with their ordered stages (first page, max size). Pipelines are
 * read-only until a later issue adds management, and an organization has very few. Once per
 * request.
 */
export const listPipelines = cache(async (orgId: string): Promise<Pipeline[]> => {
  const page = await apiFetch(
    `/api/v1/organizations/${encodeURIComponent(orgId)}/pipelines?limit=100`,
    { schema: pipelinePageSchema },
  );
  return page.items;
});
