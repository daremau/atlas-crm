import type { Pipeline } from "@atlas/contracts";

/**
 * The stage a new deal starts in: the pipeline's first OPEN stage by position (the API defaults
 * the same way). Falls back to the first stage of any type, and to `""` for a pipeline without
 * stages, which the form then reports as "Choose a stage".
 */
export function firstOpenStageId(pipeline: Pipeline | undefined): string {
  if (pipeline === undefined) return "";
  const ordered = [...pipeline.stages].sort((a, b) => a.position - b.position);
  return (ordered.find((stage) => stage.type === "OPEN") ?? ordered[0])?.id ?? "";
}

/** The default pipeline first, then the rest in the order the API returned them. */
export function defaultFirst(pipelines: readonly Pipeline[]): Pipeline[] {
  return [...pipelines].sort((a, b) => {
    if (a.isDefault === b.isDefault) return 0;
    return a.isDefault ? -1 : 1;
  });
}

/**
 * A requested pipeline (e.g. `?pipelineId=` from the board) first, then the rest default-first.
 * An unknown id falls back to the default order, so a bad link still creates into the default.
 */
export function requestedFirst(
  pipelines: readonly Pipeline[],
  pipelineId: string | null,
): Pipeline[] {
  const requested = pipelines.find((item) => item.id === pipelineId);
  if (requested === undefined) return defaultFirst(pipelines);
  return [requested, ...defaultFirst(pipelines).filter((item) => item.id !== requested.id)];
}
