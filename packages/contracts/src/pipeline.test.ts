import { describe, expect, it } from "vitest";
import { STAGE_TYPES, pipelineSchema } from "./index.js";

describe("pipeline contracts", () => {
  it("mirrors the pipeline_stages.type check constraint", () => {
    expect([...STAGE_TYPES]).toEqual(["OPEN", "WON", "LOST"]);
  });

  it("accepts a pipeline with ordered stages and rejects an unknown stage type", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const good = {
      id,
      name: "Sales pipeline",
      isDefault: true,
      stages: [{ id, name: "Lead", position: 0, type: "OPEN" }],
    };
    expect(pipelineSchema.safeParse(good).success).toBe(true);
    const bad = { ...good, stages: [{ id, name: "Lead", position: 0, type: "MAYBE" }] };
    expect(pipelineSchema.safeParse(bad).success).toBe(false);
  });
});
