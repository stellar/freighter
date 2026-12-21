import BigNumber from "bignumber.js";

const MIN_DECIMALS = 2;

/** An integer amount in the token's smallest unit, as whole units. */
export const toWholeUnits = (amount: string, decimals: number): BigNumber =>
  new BigNumber(amount).shiftedBy(-decimals);

/**
 * An amount for display: thousands separators and at least two decimals.
 * Every digit is kept, so the amount shown is the exact amount. The token
 * code follows when given.
 */
export const formatTokenForDisplay = (
  amount: BigNumber,
  code?: string,
): string => {
  const decimals = Math.max(MIN_DECIMALS, amount.decimalPlaces() ?? 0);
  const formatted = amount.toFormat(decimals);

  return code ? `${formatted} ${code}` : formatted;
};
