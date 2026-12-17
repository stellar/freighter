import BigNumber from "bignumber.js";
import {
  formatAmountPreserveCursor,
  formatFiatAmount,
  formatTokenPrice,
  formattedBuffer,
  getValidBigNumber,
  isValidPositiveAmount,
  normalizeNumericString,
  roundUsdValue,
  trimTrailingZeros,
} from "../formatters";

describe("normalizeNumericString", () => {
  it("strips non-numeric characters", () => {
    expect(normalizeNumericString("1a2b3")).toBe("123");
    expect(normalizeNumericString("abc")).toBe("");
    expect(normalizeNumericString("$1,234.56")).toBe("1234.56");
  });

  it("keeps a single decimal point and drops subsequent ones", () => {
    expect(normalizeNumericString("1.2.3")).toBe("1.23");
    expect(normalizeNumericString("1..2")).toBe("1.2");
    expect(normalizeNumericString("1.2.3.4")).toBe("1.234");
  });

  it("handles values starting or ending with a decimal", () => {
    expect(normalizeNumericString(".5")).toBe(".5");
    expect(normalizeNumericString("5.")).toBe("5.");
  });

  it("preserves a single valid decimal value unchanged", () => {
    expect(normalizeNumericString("123.456")).toBe("123.456");
    expect(normalizeNumericString("0")).toBe("0");
    expect(normalizeNumericString("")).toBe("");
  });
});

describe("getValidBigNumber", () => {
  it("returns null for empty or decimal-only inputs", () => {
    expect(getValidBigNumber("")).toBeNull();
    expect(getValidBigNumber(".")).toBeNull();
    expect(getValidBigNumber("abc")).toBeNull();
  });

  it("returns a BigNumber for valid numeric strings", () => {
    const result = getValidBigNumber("1.5");
    expect(result).toBeInstanceOf(BigNumber);
    expect(result?.toString()).toBe("1.5");
  });

  it("normalizes multi-decimal input before parsing", () => {
    // "1.2.3" normalizes to "1.23"
    expect(getValidBigNumber("1.2.3")?.toString()).toBe("1.23");
  });

  it("returns BigNumber(0) for zero input", () => {
    expect(getValidBigNumber("0")?.toString()).toBe("0");
  });

  it("returns a BigNumber for negative-like input by stripping the sign", () => {
    // cleanAmount strips "-", so "-5" becomes "5"
    expect(getValidBigNumber("-5")?.toString()).toBe("5");
  });
});

describe("isValidPositiveAmount", () => {
  it("returns false for empty, decimal-only, or non-numeric input", () => {
    expect(isValidPositiveAmount("")).toBe(false);
    expect(isValidPositiveAmount(".")).toBe(false);
    expect(isValidPositiveAmount("abc")).toBe(false);
  });

  it("returns false for zero", () => {
    expect(isValidPositiveAmount("0")).toBe(false);
    expect(isValidPositiveAmount("0.00")).toBe(false);
  });

  it("returns true for positive amounts", () => {
    expect(isValidPositiveAmount("1")).toBe(true);
    expect(isValidPositiveAmount("0.00001")).toBe(true);
    expect(isValidPositiveAmount("1000000")).toBe(true);
  });

  it("returns true after normalizing multi-decimal input", () => {
    // "1.2.3" → "1.23" → > 0
    expect(isValidPositiveAmount("1.2.3")).toBe(true);
  });
});

describe("trimTrailingZeros", () => {
  it("removes trailing zeros from decimal numbers", () => {
    expect(trimTrailingZeros("1.5000")).toBe("1.5");
    expect(trimTrailingZeros("3.14000")).toBe("3.14");
    expect(trimTrailingZeros("0.1230000")).toBe("0.123");
  });

  it("removes decimal point when all decimals are zeros", () => {
    expect(trimTrailingZeros("100.0000")).toBe("100");
    expect(trimTrailingZeros("42.0")).toBe("42");
    expect(trimTrailingZeros("1.0")).toBe("1");
  });

  it("returns number unchanged when no decimal point", () => {
    expect(trimTrailingZeros("100")).toBe("100");
    expect(trimTrailingZeros("42")).toBe("42");
    expect(trimTrailingZeros("0")).toBe("0");
  });

  it("handles numbers with no trailing zeros", () => {
    expect(trimTrailingZeros("1.234")).toBe("1.234");
    expect(trimTrailingZeros("0.5")).toBe("0.5");
    expect(trimTrailingZeros("999.999")).toBe("999.999");
  });

  it("handles edge cases", () => {
    expect(trimTrailingZeros("")).toBe("");
    expect(trimTrailingZeros(".5000")).toBe(".5");
    expect(trimTrailingZeros("0.0")).toBe("0");
    expect(trimTrailingZeros(".0")).toBe("");
  });

  it("handles single decimal digit", () => {
    expect(trimTrailingZeros("5.0")).toBe("5");
    expect(trimTrailingZeros("5.1")).toBe("5.1");
  });

  it("handles already trimmed numbers", () => {
    expect(trimTrailingZeros("123.456")).toBe("123.456");
    expect(trimTrailingZeros("0.1")).toBe("0.1");
    expect(trimTrailingZeros("999")).toBe("999");
  });

  it("handles very small decimal numbers", () => {
    expect(trimTrailingZeros("0.0001000")).toBe("0.0001");
    expect(trimTrailingZeros("0.00010")).toBe("0.0001");
  });

  it("handles large numbers with decimals", () => {
    expect(trimTrailingZeros("1234567.89000")).toBe("1234567.89");
    expect(trimTrailingZeros("1000000.0000")).toBe("1000000");
  });
});

describe("formatAmountPreserveCursor", () => {
  it("returns an empty amount for a fully-cleared field (not '0')", () => {
    // Erasing every digit must stay empty so the input can show its placeholder
    // or just the "$" prefix, rather than snapping back to a non-erasable "0".
    expect(formatAmountPreserveCursor("", "12").amount).toBe("");
    expect(formatAmountPreserveCursor("", "1.23").amount).toBe("");
  });

  it("still formats a non-empty amount", () => {
    expect(formatAmountPreserveCursor("12", "1").amount).toBe("12");
    expect(formatAmountPreserveCursor("1.23", "1.2", 2).amount).toBe("1.23");
  });
});

describe("formatFiatAmount", () => {
  it("formats a USD amount, rounded half-up to two decimals", () => {
    expect(formatFiatAmount("1149.239")).toBe("$1,149.24");
    expect(formatFiatAmount("1149.234")).toBe("$1,149.23");
    expect(formatFiatAmount("0.5")).toBe("$0.50");
  });

  // A total that is genuinely zero — a network that prices no tokens, or an
  // unfunded account — renders this rather than being hidden. A total that
  // exists but could not be read uses NO_FIAT_VALUE; see getTotalUsdLabel.
  it("falls back to $0.00 rather than hiding the value", () => {
    expect(formatFiatAmount("0")).toBe("$0.00");
    expect(formatFiatAmount()).toBe("$0.00");
  });

  // A default parameter would only cover `undefined`; these would each have
  // produced "$NaN" and shipped that into the UI.
  it("treats non-numeric input as zero, never $NaN", () => {
    expect(formatFiatAmount("")).toBe("$0.00");
    expect(formatFiatAmount(null)).toBe("$0.00");
    expect(formatFiatAmount("not a number")).toBe("$0.00");
  });
});

describe("formattedBuffer", () => {
  const bytes = new Uint8Array(32).fill(0xab);
  const hex = "ab".repeat(32);

  it("renders raw bytes as truncated uppercase hex", () => {
    expect(formattedBuffer(bytes)).toBe("ABAB\u2026ABAB");
  });

  it("passes through a string that is already hex", () => {
    // SDK 17's revokeSignerSponsorship arm hands us hex strings, not bytes,
    // for sha256Hash / preAuthTx signer keys.
    expect(formattedBuffer(hex)).toBe("ABAB\u2026ABAB");
  });

  it("renders bytes and their hex string identically", () => {
    expect(formattedBuffer(hex)).toBe(formattedBuffer(bytes));
  });
});

describe("roundUsdValue", () => {
  // Half-up to the cent, like mobile's fiat formatter: the two apps must show
  // the same header price for the same quote.
  it("rounds to the nearest cent instead of flooring", () => {
    expect(roundUsdValue("0.226429")).toBe("0.23");
    expect(roundUsdValue("1.126641")).toBe("1.13");
    expect(roundUsdValue("0.009")).toBe("0.01");
    expect(roundUsdValue("1.235")).toBe("1.24");
    expect(roundUsdValue("1.234")).toBe("1.23");
  });

  it("never returns a negative zero", () => {
    expect(roundUsdValue("-0.004")).toBe("0.00");
    expect(roundUsdValue("-0.005")).toBe("-0.01");
  });
});

/**
 * The shared test values from
 * wallet-eng-monorepo/design-docs/token-price-display/requirements.md (§4).
 * Mobile tests the same rows. Keep the two lists the same.
 */
describe("formatTokenPrice", () => {
  it.each([
    ["68432.1789", "$68,432.17"],
    ["1234.5678", "$1,234.56"],
    ["67100", "$67,100.00"],
    ["12.3456", "$12.34"],
    ["12.0034", "$12.00"],
    ["1.23456", "$1.2345"],
    ["1.0022", "$1.0022"],
    ["1.9999", "$1.9999"],
    ["1.0002", "$1.0002"],
    ["1.00015", "$1.0001"],
    ["1.00005", "$1.00"],
    ["1.5", "$1.50"],
    ["1", "$1.00"],
    ["0.99999", "$0.9999"],
    ["0.889234", "$0.8892"],
    ["0.176421", "$0.1764"],
    ["0.100023", "$0.10"],
    ["0.17", "$0.17"],
    ["0.0123456", "$0.01234"],
    ["0.0100002", "$0.01"],
    ["0.000012345", "$0.00001234"],
    ["0.0000118", "$0.0000118"],
    ["0", "--"],
  ])("formats %s as %s", (input, expected) => {
    expect(formatTokenPrice(input)).toBe(expected);
  });

  it("truncates and does not round", () => {
    expect(formatTokenPrice("9.99999")).toBe("$9.9999");
    expect(formatTokenPrice("0.99999999")).toBe("$0.9999");
  });

  it("shows -- for a negative or non-numeric price", () => {
    expect(formatTokenPrice("-1.5")).toBe("--");
    expect(formatTokenPrice("abc")).toBe("--");
    expect(formatTokenPrice("")).toBe("--");
    expect(formatTokenPrice(undefined)).toBe("--");
    expect(formatTokenPrice(null)).toBe("--");
  });

  it("accepts a BigNumber", () => {
    expect(formatTokenPrice(new BigNumber("0.176421"))).toBe("$0.1764");
  });

  it("keeps every digit of a price above 2^53", () => {
    expect(formatTokenPrice("9007199254740993.129")).toBe(
      "$9,007,199,254,740,993.12",
    );
  });
});
