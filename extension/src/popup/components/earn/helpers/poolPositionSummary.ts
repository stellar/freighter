import BigNumber from "bignumber.js";

import { PoolPosition } from "@shared/api/types/blend";
import { isEarnSupportedPool } from "@shared/constants/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { compareByValueDesc, ItemValue } from "popup/helpers/compareByValue";

import { getSupplyRowDecimals, toDisplayTokens } from "./positionRows";

export interface PoolPositionSummary {
  /** The pool's total value to this account. Null when unpriced. */
  totalUsd: number | null;
  /**
   * Interest held across every supplied asset (on what is still supplied, not
   * a lifetime total). Null if ANY row is unpriced — a partial sum would
   * understate the figure while looking authoritative.
   */
  interestUsd: number | null;
  /** Interest as a fraction of principal (0.0254 = 2.54%). Null when underivable. */
  gainPercent: number | null;
  /**
   * The account's net rate in this pool: supply earnings minus borrow
   * interest, over its supplied USD.
   */
  apy: number | null;
}

/**
 * Interest as a share of principal (total minus interest). Null when either
 * figure is unknown. A position that is entirely accrued interest has no
 * principal to measure against, so the ratio is null there too, not infinite.
 */
export const getGainPercent = (
  totalUsd: number | null,
  interestUsd: number | null,
): number | null => {
  if (totalUsd === null || interestUsd === null) {
    return null;
  }
  const principal = new BigNumber(totalUsd).minus(interestUsd);
  if (principal.lte(0)) {
    return null;
  }
  return new BigNumber(interestUsd).dividedBy(principal).toNumber();
};

/**
 * The pool-level figures behind a Positions pool card and the pool position
 * screen's header.
 *
 * Deliberately separate from `getPositionSummary`, which is supply-scoped and
 * answers a different question (what one asset is doing). Keeping them apart
 * is what lets each own its totals explicitly instead of sharing a mode flag.
 *
 * The gain is measured against PRINCIPAL, not the current total: an account
 * that put in 1252.57 and now holds 1284.32 has gained 2.53% of what it
 * committed, not 2.47% of what it now has. Same convention the token screen
 * uses for deposits.
 *
 * Borrows are deliberately not surfaced on this screen: `totalUsd` is the
 * SUPPLIED side (`position.suppliedUsd`), not `netUsd` ("supplied minus
 * borrowed"). The rows this total heads list supplied assets only, so a
 * borrow-carrying position would otherwise show a header that disagrees with
 * its own list — e.g. $1,000 supplied and $400 borrowed nets to a $600
 * header sitting above a list that reads $1,000. `netUsd` is used only as a
 * fallback for the (currently theoretical) case where `suppliedUsd` itself is
 * unpriced but `netUsd` is not.
 */
export const getPoolPositionSummary = (
  position: PoolPosition,
): PoolPositionSummary => {
  const supply = position.blend?.supply || [];
  const totalUsd = position.suppliedUsd ?? position.netUsd ?? null;

  // A position with no detail at all has UNKNOWN interest, not zero — the
  // difference `[].reduce(…, 0)` would silently erase. A position whose detail
  // is present but empty genuinely has none, so that case really is 0.
  //
  // Within a populated list, one unpriced row makes the whole total unknown:
  // reduced with a null-poison rather than filtered, so a partial sum can never
  // masquerade as complete.
  const interestUsd = !position.blend
    ? null
    : supply.reduce<number | null>((sum, row) => {
        if (sum === null || row.interestEarnedUsd === null) {
          return null;
        }
        return sum + row.interestEarnedUsd;
      }, 0);

  const gainPercent = getGainPercent(totalUsd, interestUsd);

  return {
    totalUsd,
    interestUsd,
    gainPercent,
    apy: position.netApy ?? null,
  };
};

/**
 * A pool's worth for ordering: the USD total its card shows, else the sum of
 * its tokens' amounts. That sum adds up different tokens, so it only ranks
 * pools that have no price, never against a priced one.
 */
const getPoolValue = (
  position: PoolPosition,
  networkDetails: NetworkDetails,
): ItemValue => ({
  usd: getPoolPositionSummary(position).totalUsd,
  amount: (position.blend?.supply || []).reduce(
    (sum, row) =>
      sum.plus(
        toDisplayTokens(
          row.totalTokens,
          getSupplyRowDecimals(row, networkDetails),
        ) ?? 0,
      ),
    new BigNumber(0),
  ),
});

/**
 * The Positions tab's order, as on mobile: the pool Earn deposits into first,
 * then the rest. Within each group the highest USD value comes first, then the
 * pools with no price, by amount (see `compareByValueDesc`). Equal values keep
 * the backend's order.
 */
export const sortPositionsByValue = (
  positions: PoolPosition[],
  networkDetails: NetworkDetails,
): PoolPosition[] => {
  const isEarnPool = (position: PoolPosition) =>
    isEarnSupportedPool(position.id, networkDetails);

  return [...positions].sort(
    (a, b) =>
      Number(isEarnPool(b)) - Number(isEarnPool(a)) ||
      compareByValueDesc(
        getPoolValue(a, networkDetails),
        getPoolValue(b, networkDetails),
      ),
  );
};
