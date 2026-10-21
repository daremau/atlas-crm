import { describe, expect, it } from "vitest";
import {
  boardHref,
  clearBoardFilters,
  fromListParams,
  hasBoardFilters,
  listHrefForBoard,
  parseBoardParams,
} from "./board-params";
import { DEFAULT_PARAMS } from "./list-params";

const ID = "7b1e8f3a-2d54-4c1e-9a3b-0f6d5e4c3b2a";

describe("parseBoardParams", () => {
  it("defaults to nothing set", () => {
    expect(parseBoardParams({})).toEqual({
      pipelineId: undefined,
      owner: undefined,
      q: undefined,
    });
  });

  it("keeps valid values", () => {
    expect(parseBoardParams({ pipelineId: ID, owner: "me", q: "acme" })).toEqual({
      pipelineId: ID,
      owner: "me",
      q: "acme",
    });
    expect(parseBoardParams({ owner: ID }).owner).toBe(ID);
  });

  it("drops each invalid value on its own", () => {
    expect(parseBoardParams({ pipelineId: "nope", owner: "someone", q: "x".repeat(300) })).toEqual({
      pipelineId: undefined,
      owner: undefined,
      q: undefined,
    });
    expect(parseBoardParams({ pipelineId: "nope", owner: "me" }).owner).toBe("me");
  });

  it("reads the first of repeated keys and ignores empty ones", () => {
    expect(parseBoardParams({ q: ["a", "b"], owner: "" }).q).toBe("a");
    expect(parseBoardParams({ owner: "" }).owner).toBeUndefined();
  });
});

describe("board hrefs", () => {
  it("omits unset values", () => {
    expect(boardHref({ pipelineId: undefined, owner: undefined, q: undefined })).toBe(
      "/app/deals/board",
    );
    expect(boardHref({ pipelineId: ID, owner: "me", q: "a b" })).toBe(
      `/app/deals/board?pipelineId=${ID}&owner=me&q=a+b`,
    );
  });

  it("clears only the filters", () => {
    const params = { pipelineId: ID, owner: "me", q: "x" };
    expect(clearBoardFilters(params)).toEqual({ pipelineId: ID, owner: undefined, q: undefined });
    expect(hasBoardFilters(params)).toBe(true);
    expect(hasBoardFilters(clearBoardFilters(params))).toBe(false);
  });

  it("links the list view with the same filters and an optional stage", () => {
    const params = { pipelineId: ID, owner: "me", q: "x" };
    expect(listHrefForBoard(params)).toBe(`/app/deals?q=x&pipelineId=${ID}&owner=me`);
    expect(listHrefForBoard(params, ID)).toContain(`stageId=${ID}`);
  });

  it("maps list state back to board state", () => {
    expect(fromListParams({ ...DEFAULT_PARAMS, pipelineId: ID, q: "x", owner: "me" })).toEqual({
      pipelineId: ID,
      owner: "me",
      q: "x",
    });
  });
});
