import { describe, expect, it } from "vitest";
import { PermanentError } from "@atlas/queue";
import { dealValueToMoney } from "./money.js";

describe("dealValueToMoney", () => {
  it("renders exact decimals without float arithmetic", () => {
    expect(dealValueToMoney(10)).toBe("10.00");
    expect(dealValueToMoney(1250.5)).toBe("1250.50");
    expect(dealValueToMoney(0)).toBe("0.00");
    expect(dealValueToMoney(999999999999.99)).toBe("999999999999.99");
  });

  it("rejects anything retry cannot fix", () => {
    for (const bad of ["10.00", null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      expect(() => dealValueToMoney(bad), JSON.stringify(bad)).toThrow(PermanentError);
    }
  });

  it("rejects numbers that do not stringify to plain decimals", () => {
    // 1e21 stringifies to "1e+21": a corrupt read, never a retryable one.
    expect(() => dealValueToMoney(1e21)).toThrow("Deal value is not in plain decimal form");
  });
});
