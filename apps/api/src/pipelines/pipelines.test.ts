import { describe, expect, it } from "vitest";
import { toPipeline } from "./pipelines.repository.js";

const id = "00000000-0000-4000-8000-000000000001";

describe("toPipeline", () => {
  it("sorts stages by position whatever order the rows arrive in", () => {
    const pipeline = toPipeline({
      id,
      name: "Sales pipeline",
      is_default: true,
      pipeline_stages: [
        { id, name: "Won", position: 4, type: "WON" },
        { id, name: "Lead", position: 0, type: "OPEN" },
        { id, name: "Lost", position: 5, type: "LOST" },
        { id, name: "Qualified", position: 1, type: "OPEN" },
      ],
    });
    expect(pipeline.isDefault).toBe(true);
    expect(pipeline.stages.map((stage) => stage.name)).toEqual([
      "Lead",
      "Qualified",
      "Won",
      "Lost",
    ]);
  });

  it("refuses an unknown stage type instead of passing it through", () => {
    expect(() =>
      toPipeline({
        id,
        name: "P",
        is_default: false,
        pipeline_stages: [{ id, name: "X", position: 0, type: "MAYBE" }],
      }),
    ).toThrow(/stage type/);
  });
});
