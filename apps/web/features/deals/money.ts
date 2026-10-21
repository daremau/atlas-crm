import { DEFAULT_CURRENCY, normalizeMoney } from "@atlas/contracts";

/**
 * Money in the UI (D-053). An amount is a decimal STRING from the API to the screen. It is
 * formatted by handing that string to `Intl.NumberFormat`, which formats decimal strings exactly
 * (no binary floating point is involved), and it is never converted to a JS number.
 */

/** The display locale. Fixed, not the browser's, so the server and the browser render the same text. */
export const MONEY_LOCALE = "en-US";

/**
 * The currencies the form offers. UX only: the API accepts any three upper-case letters, so a deal
 * created elsewhere with another code still displays (and keeps its code when edited).
 * Keep in sync with the currency select in the e2e tests.
 */
export const CURRENCY_OPTIONS = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "JPY",
  "BRL",
  "MXN",
  "ARS",
  "CLP",
] as const;

export { DEFAULT_CURRENCY };

// `Intl.NumberFormat#format` accepts decimal strings; the DOM typings only name this template type.
type StringNumeric = `${number}`;

/**
 * `"1250.50"` + `"USD"` -> `"$1,250.50"`. An unknown currency code (Intl throws RangeError) falls
 * back to the plain amount followed by the code, so the value is never hidden.
 */
export function formatMoney(
  value: string,
  currency: string,
  locale: string = MONEY_LOCALE,
): string {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(
      value as StringNumeric,
    );
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return `${value} ${currency}`;
  }
}

/**
 * Prepares what the user typed for the contract's amount rules: trims, drops grouping commas
 * ("1,250.5" -> "1250.5") and nothing else. Whether the result is a valid amount is decided by
 * `moneyAmountSchema`; the two-decimal padding is the contract's `normalizeMoney`.
 */
export function cleanMoneyInput(raw: string): string {
  const text = raw.trim();
  // Only real thousands separators go ("1,250.50", "12,345,678"). A comma anywhere else ("2000,50",
  // "1,25") stays, so the contract rejects it instead of silently changing the amount.
  return GROUPED_INTEGER.test(text) ? text.replaceAll(",", "") : text;
}

const GROUPED_INTEGER = /^\d{1,3}(,\d{3})+(\.\d*)?$/;

export { normalizeMoney };
