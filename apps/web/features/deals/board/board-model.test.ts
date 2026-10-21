import { describe, expect, it } from "vitest";
import { applyMove, cardsInStage, countLabel } from "./board-model";
import type { BoardCard } from "./board-model";

const card = (id: string, stageId: string): BoardCard => ({
  id,
  name: `Deal ${id}`,
  version: 1,
  stageId,
  ownerId: null,
  ownerName: "Unassigned",
  companyName: null,
  value: "10.00",
  currency: "USD",
  expectedCloseDate: null,
  movable: true,
});

describe("applyMove", () => {
  it("moves only the named card and keeps every other reference", () => {
    const a = card("a", "s1");
    const b = card("b", "s1");
    const c = card("c", "s2");
    const next = applyMove([a, b, c], { dealId: "b", stageId: "s2" });
    expect(next[0]).toBe(a);
    expect(next[2]).toBe(c);
    expect(next[1]).toEqual({ ...b, stageId: "s2" });
    expect(next[1]).not.toBe(b);
  });

  it("returns the same array for a same-stage move or an unknown card", () => {
    const cards = [card("a", "s1")];
    expect(applyMove(cards, { dealId: "a", stageId: "s1" })).toBe(cards);
    expect(applyMove(cards, { dealId: "zzz", stageId: "s2" })).toBe(cards);
  });
});

describe("column grouping", () => {
  it("groups by stage and keeps the given order", () => {
    const cards = [card("a", "s1"), card("b", "s2"), card("c", "s1")];
    expect(cardsInStage(cards, "s1").map((c) => c.id)).toEqual(["a", "c"]);
    expect(cardsInStage(cards, "s3")).toEqual([]);
  });

  it("labels a cut column with a plus", () => {
    expect(countLabel(12, false)).toBe("12");
    expect(countLabel(50, true)).toBe("50+");
    expect(countLabel(51, true)).toBe("51+");
    expect(countLabel(0, false)).toBe("0");
  });
});
