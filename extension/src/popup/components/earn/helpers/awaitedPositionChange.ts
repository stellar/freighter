import BigNumber from "bignumber.js";

import { AccountPositions } from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { AwaitedPositionChange } from "popup/ducks/earn";

import { getSupplyRowDecimals } from "./positionRows";

/** How long Home waits for a change to show in Positions before giving up. */
export const AWAITED_POSITION_CHANGE_MS = 30_000;

/** How often Home re-reads Positions while it waits. */
export const AWAITED_POSITION_CHANGE_POLL_MS = 3_000;

/**
 * A change counts as landed once the position has moved by the amount divided
 * by this: half of it, for the reason `AwaitedPositionChange` gives.
 */
export const AWAITED_POSITION_CHANGE_DIVISOR = 2;

/**
 * Whether these positions already include the awaited change.
 *
 * A deposit has landed when the deposited reserve holds at least the amount
 * the deposit should have brought it to. A deposit with no bar (the balance
 * before it is unknown) can't be measured.
 *
 * A withdrawal has landed when the token's row holds at most the amount the
 * withdrawal should have brought it down to, or when the row, or its pool,
 * is gone. A pool that comes with no detail holds something unknown rather
 * than nothing (see `suppliesTokens` in @shared/api/helpers/blend), so its
 * row isn't gone.
 *
 * A token whose scale is unknown can't be measured either. Whatever can't be
 * measured keeps the wait going until it expires; every read along the way
 * still updates Positions.
 */
export const hasPositionChangeLanded = (
  positions: AccountPositions,
  awaited: AwaitedPositionChange,
  networkDetails: NetworkDetails,
): boolean => {
  const pool = positions.positions.find(
    (position) => position.id === awaited.poolId,
  );
  const row = pool?.blend?.supply.find(
    (supply) => supply.assetId === awaited.assetId,
  );
  if (!row) {
    // Gone with its pool, or missing from a pool that lists its tokens.
    return awaited.kind === "withdraw" && (!pool || Boolean(pool.blend));
  }

  const decimals = getSupplyRowDecimals(row, networkDetails);
  if (decimals === null) {
    return false;
  }
  const tokens = new BigNumber(row.totalTokens).shiftedBy(-decimals);
  if (awaited.kind === "withdraw") {
    return tokens.lte(awaited.maxTokens);
  }
  return awaited.minTokens !== null && tokens.gte(awaited.minTokens);
};
