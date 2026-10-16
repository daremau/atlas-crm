import { z } from "zod";
import { pageSchema } from "./pagination.js";

/**
 * Pipelines and ordered stages (CRM-020, D-050). Read-only for clients: there are no request
 * schemas, because nothing can create or change a pipeline yet. Every organization gets one default
 * pipeline from `create_organization` (D-002).
 */

// Mirrors the `pipeline_stages.type` check constraint; keep the two lists identical.
export const STAGE_TYPES = ["OPEN", "WON", "LOST"] as const;
export type StageType = (typeof STAGE_TYPES)[number];

export const pipelineStageSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Zero-based and gap-free from the default pipeline; unique per pipeline. */
  position: z.number().int().min(0),
  type: z.enum(STAGE_TYPES),
});

export const pipelineSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  isDefault: z.boolean(),
  /** Ordered by `position`. */
  stages: z.array(pipelineStageSchema),
});

export const pipelinePageSchema = pageSchema(pipelineSchema);

export type PipelineStage = z.infer<typeof pipelineStageSchema>;
export type Pipeline = z.infer<typeof pipelineSchema>;
