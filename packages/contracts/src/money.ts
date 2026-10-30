import { z } from "zod";

/**
 * Money (D-053, refining D-011). An amount is ALWAYS a decimal string on the wire and in the API,
 * never a floating-point number: no code path parses it into a JS number or does arithmetic on it
 * (a unit test greps for that). Totals are computed in SQL.
 *
 * `^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$` means: no sign, no exponent, no leading zeros, at most
 * 12 integer digits and 2 decimals, so the largest amount is 999999999999.99 (`numeric(14,2)`).
 */
export const MONEY_PATTERN = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;

export const MONEY_MESSAGE = "Enter an amount like 1250 or 1250.50";

/** `"1250.5"` -> `"1250.50"`, `"12"` -> `"12.00"`. Pure string work; the input must match MONEY_PATTERN. */
export function normalizeMoney(amount: string): string {
  const [whole = "0", fraction = ""] = amount.split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

/**
 * Compares two decimal-string amounts without ever parsing them into JS numbers (D-053): integer
 * parts by length then lexicographically (no leading zeros exist), fractions padded to two
 * digits. Returns a negative number, zero, or a positive number like a comparator.
 */
export function compareMoney(a: string, b: string): number {
  const [aWhole = "", aFraction = ""] = a.split(".");
  const [bWhole = "", bFraction = ""] = b.split(".");
  if (aWhole.length !== bWhole.length) return aWhole.length < bWhole.length ? -1 : 1;
  if (aWhole !== bWhole) return aWhole < bWhole ? -1 : 1;
  const aPadded = aFraction.padEnd(2, "0");
  const bPadded = bFraction.padEnd(2, "0");
  if (aPadded !== bPadded) return aPadded < bPadded ? -1 : 1;
  return 0;
}

/** A request amount: validated as text and normalised to two decimals. A JSON number is rejected. */
export const moneyAmountSchema = z
  .string({ error: MONEY_MESSAGE })
  .trim()
  .regex(MONEY_PATTERN, MONEY_MESSAGE)
  .transform(normalizeMoney);

/** The same amount as the API returns it: always exactly two decimals. */
export const moneyAmountResponseSchema = z.string().regex(/^(0|[1-9][0-9]{0,11})\.[0-9]{2}$/);

/** ISO 4217-shaped code: three upper-case letters (the database check mirrors it). */
export const CURRENCY_MESSAGE = "Enter a 3-letter currency code like USD";

export const currencySchema = z
  .string({ error: CURRENCY_MESSAGE })
  .trim()
  .regex(/^[A-Z]{3}$/, CURRENCY_MESSAGE);

export const DEFAULT_CURRENCY = "USD";
