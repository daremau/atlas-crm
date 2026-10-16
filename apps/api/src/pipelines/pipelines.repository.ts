import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { STAGE_TYPES } from "@atlas/contracts";
import type { Pipeline, PipelineStage } from "@atlas/contracts";
import type { NameIdCursor } from "../common/pagination/cursor.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

/**
 * A pipeline with its stages embedded. Stages are bounded by construction: clients cannot create
 * them (D-050), so the only pipelines that exist carry the handful of stages the system created.
 */
const PIPELINE_WITH_STAGES =
  "id, name, is_default, pipeline_stages(id, name, position, type)" as const;

interface PipelineRow {
  id: string;
  name: string;
  is_default: boolean;
  pipeline_stages: { id: string; name: string; position: number; type: string }[];
}

function toStageType(value: string): PipelineStage["type"] {
  const type = STAGE_TYPES.find((candidate) => candidate === value);
  if (type === undefined) throw new Error(`Unexpected stage type "${value}"`);
  return type;
}

/** Maps a row to the contract shape, sorting stages by `position` whatever order they arrived in. */
export function toPipeline(row: PipelineRow): Pipeline {
  return {
    id: row.id,
    name: row.name,
    isDefault: row.is_default,
    stages: row.pipeline_stages
      .map((stage) => ({
        id: stage.id,
        name: stage.name,
        position: stage.position,
        type: toStageType(stage.type),
      }))
      .sort((a, b) => a.position - b.position),
  };
}

/** Quotes a value for use inside a PostgREST `or=(...)` filter (`\` and `"` escaped). */
function quoteFilterValue(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/**
 * All Supabase access for pipelines, through the caller's user-scoped client (read-only, D-050).
 * Every statement also filters on the route's organization id explicitly (D-046).
 */
@Injectable()
export class PipelinesRepository {
  constructor(private readonly logger: PinoLogger) {}

  /** Up to `limit` pipelines ordered by `(name, id)`; the service asks for one extra row. */
  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    after: NameIdCursor | undefined,
  ): Promise<Pipeline[]> {
    let query = client
      .from("pipelines")
      .select(PIPELINE_WITH_STAGES)
      .eq("organization_id", orgId)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .order("position", { ascending: true, referencedTable: "pipeline_stages" })
      .limit(limit);
    if (after !== undefined) {
      const name = quoteFilterValue(after.name);
      query = query.or(`name.gt.${name},and(name.eq.${name},id.gt.${after.id})`);
    }
    const { data, error } = await query;
    if (error) throw mapPostgrestError(error, this.logger, "pipelines.list");
    return data.map(toPipeline);
  }

  /** `null` when the pipeline does not exist in THIS organization (or RLS hides it). */
  async findById(
    client: UserSupabaseClient,
    orgId: string,
    pipelineId: string,
  ): Promise<Pipeline | null> {
    const { data, error } = await client
      .from("pipelines")
      .select(PIPELINE_WITH_STAGES)
      .eq("organization_id", orgId)
      .eq("id", pipelineId)
      .order("position", { ascending: true, referencedTable: "pipeline_stages" })
      .maybeSingle();
    if (error) throw mapPostgrestError(error, this.logger, "pipelines.get");
    return data === null ? null : toPipeline(data);
  }
}
