import { describe, expect, it } from "vitest";
import {
  MONEY_PATTERN,
  compareMoney,
  currencySchema,
  moneyAmountSchema,
  normalizeMoney,
} from "./index.js";

describe("moneyAmountSchema", () => {
  it("accepts plain decimal strings and normalises to two decimals", () => {
    const cases: [string, string][] = [
      ["0", "0.00"],
      ["0.1", "0.10"],
      ["0.10", "0.10"],
      ["1250", "1250.00"],
      ["1250.5", "1250.50"],
      ["1250.50", "1250.50"],
      ["999999999999.99", "999999999999.99"],
      [" 12.3 ", "12.30"],
    ];
    for (const [input, expected] of cases) {
      expect(moneyAmountSchema.parse(input), input).toBe(expected);
    }
  });

  it("keeps digits exactly: no float round trip", () => {
    expect(moneyAmountSchema.parse("0.30")).toBe("0.30");
    expect(moneyAmountSchema.parse("123456789012.99")).toBe("123456789012.99");
    expect(moneyAmountSchema.parse("0.10")).toBe("0.10");
  });

  it("rejects exponents, signs, leading zeros, extra decimals, overflow and non-strings", () => {
    const bad: unknown[] = [
      "1e3",
      "-5",
      "+5",
      "1.234",
      "01",
      "00.5",
      ".5",
      "5.",
      "1,000",
      "1 000",
      "",
      "abc",
      "1000000000000",
      "NaN",
      "Infinity",
      12.5,
      0,
      null,
      undefined,
      {},
    ];
    for (const input of bad) {
      expect(moneyAmountSchema.safeParse(input).success, String(input)).toBe(false);
    }
  });

  it("gives a human message", () => {
    const result = moneyAmountSchema.safeParse("1e3");
    expect(result.error?.issues[0]?.message).toBe("Enter an amount like 1250 or 1250.50");
    expect(moneyAmountSchema.safeParse(12.5).error?.issues[0]?.message).toBe(
      "Enter an amount like 1250 or 1250.50",
    );
  });
});

describe("normalizeMoney", () => {
  it("pads the fraction with string operations only", () => {
    expect(normalizeMoney("7")).toBe("7.00");
    expect(normalizeMoney("7.5")).toBe("7.50");
    expect(normalizeMoney("7.55")).toBe("7.55");
  });

  it("agrees with MONEY_PATTERN on its own output", () => {
    expect(MONEY_PATTERN.test(normalizeMoney("999999999999.9"))).toBe(true);
  });
});

describe("compareMoney", () => {
  it("orders amounts across magnitudes without numbers", () => {
    const ordered = ["0.00", "0.05", "0.50", "9.99", "10.00", "20.00", "100.00", "100.50"];
    const shuffled = [...ordered].reverse();
    expect(
      [...shuffled].sort((a, b) => {
        const c = compareMoney(a, b);
        return c === 0 ? 0 : c < 0 ? -1 : 1;
      }),
    ).toEqual(ordered);
    expect(compareMoney("100.00", "20.00")).toBeGreaterThan(0);
    expect(compareMoney("20.00", "100.00")).toBeLessThan(0);
    expect(compareMoney("10.5", "10.50")).toBe(0);
    expect(compareMoney("7.00", "7.00")).toBe(0);
  });

  it("compares same-length wholes and fractions without numbers", () => {
    expect(compareMoney("15.00", "20.00")).toBeLessThan(0);
    expect(compareMoney("20.00", "15.00")).toBeGreaterThan(0);
    expect(compareMoney("10.5", "10.60")).toBeLessThan(0);
    expect(compareMoney("10.60", "10.5")).toBeGreaterThan(0);
  });
});

describe("currencySchema", () => {
  it("accepts three upper-case letters only", () => {
    expect(currencySchema.parse("USD")).toBe("USD");
    for (const bad of ["usd", "US", "USDX", "U1D", "", 1]) {
      expect(currencySchema.safeParse(bad).success, String(bad)).toBe(false);
    }
  });
});
