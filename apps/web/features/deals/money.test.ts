import { describe, expect, it } from "vitest";
import { moneyAmountSchema } from "@atlas/contracts";
import { cleanMoneyInput, formatMoney, normalizeMoney } from "./money";

describe("formatMoney", () => {
  it("formats exact decimal strings", () => {
    expect(formatMoney("0.10", "USD")).toBe("$0.10");
    expect(formatMoney("0.00", "USD")).toBe("$0.00");
    expect(formatMoney(normalizeMoney("1250.5"), "USD")).toBe("$1,250.50");
  });

  it("does not lose digits at the largest amount", () => {
    expect(formatMoney("999999999999.99", "USD")).toBe("$999,999,999,999.99");
  });

  it("uses each currency's symbol and decimals", () => {
    expect(formatMoney("1250.50", "EUR")).toBe("€1,250.50");
    expect(formatMoney("1250.00", "JPY")).toBe("¥1,250");
    expect(formatMoney("12.00", "GBP")).toBe("£12.00");
  });

  it("shows an unlisted but well-formed code as the code", () => {
    const text = formatMoney("12.50", "ZZZ");
    expect(text).toContain("ZZZ");
    expect(text).toContain("12.50");
  });

  it("falls back to the plain amount and code when Intl rejects the code", () => {
    expect(formatMoney("12.50", "usd1")).toBe("12.50 usd1");
    expect(formatMoney("999999999999.99", "")).toBe("999999999999.99 ");
  });
});

describe("cleanMoneyInput", () => {
  it("trims and strips typed grouping commas only", () => {
    expect(cleanMoneyInput("  1,250.5 ")).toBe("1250.5");
    expect(cleanMoneyInput("1,250,000")).toBe("1250000");
    expect(cleanMoneyInput("abc")).toBe("abc");
  });

  it("leaves commas that are not thousands separators for the contract to reject", () => {
    for (const odd of ["2000,50", "1,25", "1,2345", ",500", "1,250,5"]) {
      expect(cleanMoneyInput(odd), odd).toBe(odd);
      expect(moneyAmountSchema.safeParse(cleanMoneyInput(odd)).success, odd).toBe(false);
    }
    expect(moneyAmountSchema.safeParse(cleanMoneyInput("12,345,678"))).toMatchObject({
      success: true,
      data: "12345678.00",
    });
    expect(moneyAmountSchema.safeParse(cleanMoneyInput("1,250.50"))).toMatchObject({
      success: true,
      data: "1250.50",
    });
  });

  it("feeds the contract: valid input pads to two decimals, the rest is rejected", () => {
    const parse = (text: string) => moneyAmountSchema.safeParse(cleanMoneyInput(text));
    expect(parse("1,250.5")).toMatchObject({ success: true, data: "1250.50" });
    expect(parse("12")).toMatchObject({ success: true, data: "12.00" });
    for (const bad of ["1.234", "-5", "abc", "1e3", "", "01", "1.", ".5"]) {
      expect(parse(bad).success, bad).toBe(false);
    }
  });
});
