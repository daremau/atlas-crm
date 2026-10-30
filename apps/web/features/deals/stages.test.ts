import { describe, expect, it } from "vitest";
import type { Pipeline } from "@atlas/contracts";
import { defaultFirst, firstOpenStageId, requestedFirst } from "./stages";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const pipeline: Pipeline = {
  id: id(1),
  name: "Sales",
  isDefault: true,
  stages: [
    { id: id(12), name: "Won", position: 1, type: "WON" },
    { id: id(11), name: "Lead", position: 0, type: "OPEN" },
    { id: id(13), name: "Qualified", position: 2, type: "OPEN" },
  ],
};

describe("firstOpenStageId", () => {
  it("picks the first OPEN stage by position, whatever the array order", () => {
    expect(firstOpenStageId(pipeline)).toBe(id(11));
  });

  it("skips leading closed stages", () => {
    const closedFirst: Pipeline = {
      ...pipeline,
      stages: [
        { id: id(21), name: "Lost", position: 0, type: "LOST" },
        { id: id(22), name: "Lead", position: 1, type: "OPEN" },
      ],
    };
    expect(firstOpenStageId(closedFirst)).toBe(id(22));
  });

  it("falls back to the first stage, then to nothing", () => {
    const onlyClosed: Pipeline = {
      ...pipeline,
      stages: [{ id: id(31), name: "Won", position: 0, type: "WON" }],
    };
    expect(firstOpenStageId(onlyClosed)).toBe(id(31));
    expect(firstOpenStageId({ ...pipeline, stages: [] })).toBe("");
    expect(firstOpenStageId(undefined)).toBe("");
  });
});

describe("defaultFirst", () => {
  it("moves the default pipeline to the front and keeps the rest in order", () => {
    const other = { ...pipeline, id: id(2), name: "Other", isDefault: false };
    const another = { ...pipeline, id: id(3), name: "Another", isDefault: false };
    expect(defaultFirst([other, pipeline, another]).map((item) => item.name)).toEqual([
      "Sales",
      "Other",
      "Another",
    ]);
  });
});

describe("requestedFirst", () => {
  const other = { ...pipeline, id: id(2), name: "Other", isDefault: false };
  const another = { ...pipeline, id: id(3), name: "Another", isDefault: false };

  it("moves the requested pipeline to the front, default order behind it", () => {
    expect(requestedFirst([other, pipeline, another], id(3)).map((item) => item.name)).toEqual([
      "Another",
      "Sales",
      "Other",
    ]);
  });

  it("falls back to the default order for an unknown or missing id", () => {
    expect(requestedFirst([other, pipeline, another], id(9)).map((item) => item.name)).toEqual([
      "Sales",
      "Other",
      "Another",
    ]);
    expect(requestedFirst([other, pipeline, another], null).map((item) => item.name)).toEqual([
      "Sales",
      "Other",
      "Another",
    ]);
  });
});
