import BigNumber from "bignumber.js";

/** What a list item is worth, for ordering by value. */
export interface ItemValue {
  /** The USD value, or null/undefined when there is no price. */
  usd?: BigNumber.Value | null;
  /** The amount in whole tokens, the fallback; null when unknown. */
  amount?: BigNumber.Value | null;
}

/**
 * Sort comparator for "highest value first", as on mobile: items with a USD
 * price come first, by that value, then the unpriced ones by their amount. An
 * amount is never compared with a USD value, since the two don't measure the
 * same thing. An unknown amount counts as zero. Equal items keep their order,
 * as `Array.prototype.sort` is stable.
 */
export const compareByValueDesc = (a: ItemValue, b: ItemValue): number => {
  const isAPriced = a.usd !== null && a.usd !== undefined;
  const isBPriced = b.usd !== null && b.usd !== undefined;
  if (isAPriced !== isBPriced) {
    return isAPriced ? -1 : 1;
  }

  const [valueA, valueB] = isAPriced
    ? [a.usd, b.usd]
    : [a.amount ?? 0, b.amount ?? 0];
  return new BigNumber(valueB ?? 0).comparedTo(valueA ?? 0) ?? 0;
};
