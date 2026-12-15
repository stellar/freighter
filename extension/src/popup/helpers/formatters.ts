import BigNumber from "bignumber.js";
import { xdr } from "stellar-sdk";
import { truncatedPublicKey } from "helpers/stellar";
import { CLASSIC_ASSET_DECIMALS } from "./soroban";

// remove non digits and decimal
export const cleanAmount = (s: string) => s.replace(/[^0-9.]/g, "");

export const normalizeNumericString = (value: string) => {
  const cleaned = cleanAmount(value);
  let hasDecimal = false;
  let normalized = "";

  for (const char of cleaned) {
    if (char === ".") {
      if (hasDecimal) {
        continue;
      }
      hasDecimal = true;
    }
    normalized += char;
  }

  return normalized;
};

export const getValidBigNumber = (value: string): BigNumber | null => {
  const cleanedValue = normalizeNumericString(value);

  if (!cleanedValue || cleanedValue === ".") {
    return null;
  }

  let numericValue: BigNumber;
  try {
    numericValue = new BigNumber(cleanedValue);
  } catch {
    return null;
  }

  return numericValue.isNaN() ? null : numericValue;
};

export const isValidPositiveAmount = (value: string) => {
  const numericValue = getValidBigNumber(value);

  return Boolean(numericValue && numericValue.gt(0));
};

// This assumes the specific formatting being done is Intl.NumberFormat of decimal type,
// other formats may not work out of the box
export const preserveCursor = (
  val: string, // raw value from input,
  previousVal: string, // previous state for val
  cleanedVal: string, // string after format/sanitize
) => {
  const decimal = new Intl.NumberFormat("en-US", { style: "decimal" });
  const formatted = cleanedVal.includes(",")
    ? cleanedVal
    : decimal.format(Number(cleanedVal)).toString();
  const previousCommas = (previousVal.match(/,/g) || []).length;
  const newCommas = (formatted.match(/,/g) || []).length;
  const commaDiff = Math.abs(newCommas - previousCommas);
  const cleanedDiff = val.includes(",") // compare formatted vals if previous val had formatting
    ? val.length - formatted.length
    : val.length - cleanedVal.length;

  return {
    commaDiff,
    cleanedDiff,
  };
};

/*
Logic for tracking where the cursor should be after updates/clean/sanitize.

Determine wether we need to sanitize digits and/or decimals.
For digits only, compare the previous value with the newly formatted value and move the cursor according to the difference in number of commas, and difference in number of characters in the raw value vs the cleaned/sanitized(even though we filter out anything but numbers, invalid chars still move the cursor).
If digits & decimals, do previous step on chars before the dot and also account for characters after the dot that are cleaned out but have moved the cursor.
*/
export const formatAmountPreserveCursor = (
  val: string,
  staleVal: string,
  decimals: number = CLASSIC_ASSET_DECIMALS,
  cursorPosition: number = 1,
) => {
  const decimal = new Intl.NumberFormat("en-US", { style: "decimal" });
  const maxDigits = 12;
  const cleaned = cleanAmount(val);
  // Return early so a fully-cleared field stays empty: Number("") === 0 would
  // otherwise force a non-erasable "0". Callers treat "" as their zero value.
  if (cleaned === "") {
    return { amount: "", newCursor: 0 };
  }
  // add commas to pre decimal digits
  if (cleaned.indexOf(".") !== -1) {
    const parts = cleaned.split(".");
    parts[0] = decimal.format(Number(parts[0].slice(0, maxDigits))).toString();
    parts[1] = parts[1].slice(0, decimals);

    // To preserve cursor -
    // need to account for commas and filtered chars before dot
    // and need to account for filtered chars after dot
    const uncleanedCurrentAmount = val.split(".");
    const previousVal = staleVal.split(".");

    const { commaDiff, cleanedDiff } = preserveCursor(
      uncleanedCurrentAmount[0],
      previousVal[0],
      parts[0].slice(0, maxDigits),
    );

    // after dot, need to account for filtered chars moving the cursor
    const afterDotCleanedDiff =
      uncleanedCurrentAmount[1].length - parts[1].length;
    return {
      amount: `${parts[0]}.${parts[1]}`,
      newCursor: cursorPosition + commaDiff - cleanedDiff - afterDotCleanedDiff,
    };
  }

  // no decimals, need to account for newly added commas and for chars lost to cleanAmount which moved the cursor
  const { commaDiff: _commaDiff, cleanedDiff: _cleanDiff } = preserveCursor(
    val,
    staleVal,
    cleaned.slice(0, maxDigits),
  );

  return {
    amount: decimal.format(Number(cleaned.slice(0, maxDigits))).toString(),
    newCursor: cursorPosition + _commaDiff - _cleanDiff,
  };
};

export const formatAmount = (val: string) => {
  const decimal = new Intl.NumberFormat("en-US", { style: "decimal" });
  const [wholeVal, remainderVal] = val.split(".");
  const formattedWholeVal = decimal.format(Number(wholeVal)).toString();

  if (remainderVal) {
    return `${formattedWholeVal}.${remainderVal}`;
  }

  return formattedWholeVal;
};

/**
 * Renders a hash for display as truncated uppercase hex.
 *
 * Accepts a string as well as bytes because the SDK is inconsistent: the
 * `revokeSponsorship` signer arm returns `sha256Hash` / `preAuthTx` as
 * already-hex strings (`convertXdrSignerKeyToObject`), while `setOptions`
 * returns real `Uint8Array`s. A string is passed through rather than re-encoded
 * -- encoding it again would hex the ASCII of the hex.
 */
export const formattedBuffer = (data: Uint8Array | string) =>
  truncatedPublicKey(
    (typeof data === "string"
      ? data
      : xdr.encodeBytes(data, "hex")
    ).toUpperCase(),
  );

export const scrubPathGkey = (route: string, url: string) => {
  try {
    const [base, slug] = url.split(route);
    const end = slug.indexOf("?") === -1 ? slug.length : slug.indexOf("?");
    return `${base}${route}${"REDACTED"}${slug.substring(end)}`;
  } catch (error) {
    return url;
  }
};

// Half-up to the cent, the same rounding as mobile's fiat formatter, so both
// apps show one price for one quote. `parseFloat` keeps the old tolerance for
// loosely formatted input; BigNumber does the rounding in decimal space.
export const roundUsdValue = (fullValue: string) => {
  const rounded = new BigNumber(parseFloat(fullValue)).toFixed(
    2,
    BigNumber.ROUND_HALF_UP,
  );

  // BigNumber keeps the sign on a negative zero, and "-0.00%" is not a delta.
  return rounded === "-0.00" ? "0.00" : rounded;
};

/**
 * Shown in place of a USD amount that cannot be determined — no price for the
 * token, or a total that could not be read.
 *
 * Distinct from "$0.00", which asserts a known zero. Prefer that wherever the
 * absence of value is a fact rather than a gap: an unfunded account, or a
 * network that prices no tokens.
 */
export const NO_FIAT_VALUE = "--";

/** Significant digits that a token price below $1 shows. */
const TOKEN_PRICE_SIGNIFICANT_DIGITS = 4;
/** Fewest decimal places that a token price shows. */
const TOKEN_PRICE_MIN_DECIMALS = 2;

/**
 * Formats the USD price of one token for display. Mobile has the same rule.
 * Ref: wallet-eng-monorepo/design-docs/token-price-display/requirements.md
 *
 * - $10 or more shows 2 decimal places.
 * - $1 up to $10 shows 4 decimal places.
 * - Below $1 shows 4 significant digits.
 * - The price is truncated, not rounded.
 * - Trailing zeros are removed, but at least 2 decimal places stay.
 * - Zero, a negative price and a non-number show {@link NO_FIAT_VALUE}.
 *
 * Use it for the price of one token only. Values, deltas and token amounts
 * keep their own formatters. Pass the price string that the backend sends:
 * a `number` can change the last digit.
 *
 * @example formatTokenPrice("68432.1789")  // "$68,432.17"
 * @example formatTokenPrice("1.23456")     // "$1.2345"
 * @example formatTokenPrice("0.000012345") // "$0.00001234"
 * @example formatTokenPrice("0")           // "--"
 */
export const formatTokenPrice = (price?: BigNumber.Value | null): string => {
  const value = new BigNumber(price ?? NaN);
  if (!value.isFinite() || value.lte(0)) {
    return NO_FIAT_VALUE;
  }

  let places: number;
  if (value.gte(10)) {
    places = 2;
  } else if (value.gte(1)) {
    places = 4;
  } else {
    // `BigNumber.e` is floor(log10(value)): 0.0123 → e = -2 → 5 places.
    places = TOKEN_PRICE_SIGNIFICANT_DIGITS - 1 - (value.e ?? 0);
  }

  const truncated = value.decimalPlaces(places, BigNumber.ROUND_DOWN);
  // `decimalPlaces()` counts the places without trailing zeros.
  const shownPlaces = Math.max(
    truncated.decimalPlaces() ?? 0,
    TOKEN_PRICE_MIN_DECIMALS,
  );

  // `toFormat` keeps every digit. It uses the `en-US` separators.
  return `$${truncated.toFormat(shownPlaces)}`;
};

/**
 * Formats a USD amount for display. Anything that is not a finite number —
 * `undefined`, `null`, or the empty string some callers use for "no value" —
 * formats as "$0.00", so a bare `formatFiatAmount()` is how callers write
 * that zero.
 *
 * The zero states a real total: nothing held, or a network that prices no
 * tokens. Where a total exists but could not be determined, use
 * {@link NO_FIAT_VALUE} instead — `getTotalUsdLabel` chooses between them.
 *
 * The non-numeric guard is explicit rather than a default parameter, which
 * would cover `undefined` alone and let `""` through as "$NaN".
 *
 * @example formatFiatAmount("1149.234") // "$1,149.23"
 * @example formatFiatAmount("")         // "$0.00"
 * @example formatFiatAmount()           // "$0.00"
 */
export const formatFiatAmount = (value?: string | null) => {
  const parsed = parseFloat(value ?? "");

  return `$${formatAmount(roundUsdValue(Number.isFinite(parsed) ? parsed.toString() : "0"))}`;
};

export const capitalize = (str: string) => {
  return str.charAt(0).toUpperCase() + str.slice(1);
};

/**
 * Removes trailing zeros from decimal numbers and removes decimal point if all decimals were zeros
 * @param amount - Numeric string to trim
 * @returns Trimmed numeric string
 * @example trimTrailingZeros("1.5000") // returns "1.5"
 * @example trimTrailingZeros("100.0000") // returns "100"
 */
export const trimTrailingZeros = (amount: string): string => {
  if (!amount.includes(".")) {
    return amount;
  }

  return amount.replace(/\.?0+$/, "");
};
