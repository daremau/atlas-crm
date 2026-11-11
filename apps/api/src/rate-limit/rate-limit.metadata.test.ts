import { describe, expect, it } from "vitest";
import { RATE_LIMIT_KEY } from "./rate-limit.decorator.js";
import { DashboardController } from "../dashboard/dashboard.controller.js";
import { ImportsController } from "../imports/imports.controller.js";
import { SearchController } from "../search/search.controller.js";

/**
 * Reads a handler function without detaching a method reference (the `unbound-method` rule
 * forbids `Controller.prototype.handler` reads): metadata lives on the function object, which
 * a name lookup retrieves just as well.
 */
function handlerOf(controller: object, name: string): object {
  const fn = (controller as Record<string, unknown>)[name];
  if (typeof fn !== "function") throw new Error(`missing handler ${name}`);
  return fn;
}

/**
 * Pins the limiter to its routes (CRM-056): search and dashboard wholesale, uploads only for
 * imports (the polling GETs must stay unlimited). If a limit moves, this test — not production
 * traffic — says so.
 */
describe("rate-limit placement", () => {
  it("limits search and dashboard at 60 requests per minute", () => {
    expect(Reflect.getMetadata(RATE_LIMIT_KEY, SearchController)).toEqual({
      limit: 60,
      windowSec: 60,
    });
    expect(Reflect.getMetadata(RATE_LIMIT_KEY, DashboardController)).toEqual({
      limit: 60,
      windowSec: 60,
    });
  });

  it("limits only the import upload at 30 per hour", () => {
    expect(Reflect.getMetadata(RATE_LIMIT_KEY, ImportsController)).toBeUndefined();
    const create = handlerOf(ImportsController.prototype, "create");
    expect(Reflect.getMetadata(RATE_LIMIT_KEY, create)).toEqual({
      limit: 30,
      windowSec: 3600,
    });
    for (const handler of ["list", "rejectReport", "get"]) {
      expect(
        Reflect.getMetadata(RATE_LIMIT_KEY, handlerOf(ImportsController.prototype, handler)),
        handler,
      ).toBeUndefined();
    }
  });
});
