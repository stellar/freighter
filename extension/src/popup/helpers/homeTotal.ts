import BigNumber from "bignumber.js";

import { ApiTokenPrices } from "@shared/api/types";
import { AssetType } from "@shared/api/types/account-balance";
import { PoolPosition } from "@shared/api/types/blend";
import { getPoolPositionSummary } from "popup/components/earn/helpers/poolPositionSummary";
import { getTotalUsd } from "popup/helpers/balance";
import { NO_FIAT_VALUE, formatFiatAmount } from "popup/helpers/formatters";

export enum HomeTotalLook {
  COMPLETE = "complete",
  LOADING = "loading",
  PARTIAL_LOADING = "partialLoading",
  PARTIAL = "partial",
  UNKNOWN = "unknown",
}

/** In the order the balance information sheet lists them. */
export enum HomeTotalReason {
  POSITIONS_LOADING = "positions_loading",
  POSITIONS_UPDATING = "positions_updating",
  TOKENS_LOADING = "tokens_loading",
  POSITIONS_FAILED = "positions_failed",
  POSITIONS_UNPRICED = "positions_unpriced",
  PRICES_FAILED = "prices_failed",
  TOKENS_FAILED = "tokens_failed",
}

/** "failed" means the read failed and nothing ever loaded. */
export enum HomePartStatus {
  LOADING = "loading",
  LOADED = "loaded",
  FAILED = "failed",
  NOT_OFFERED = "notOffered",
}

export interface HomeTotalTokensPart {
  status: HomePartStatus;
  /** Visible balances, hidden ones filtered out. */
  balances: AssetType[];
  isFunded: boolean | null;
  /** Null: the price request failed and there is no good copy. */
  tokenPrices: ApiTokenPrices | null | undefined;
}

export interface HomeTotalPositionsPart {
  /** Flags still loading map to "loading" in the caller. */
  status: HomePartStatus;
  positions: PoolPosition[];
  /** A deposit or withdraw is awaited for this account. */
  isUpdating: boolean;
}

export interface HomeTotal {
  look: HomeTotalLook;
  totalUsd: BigNumber | null;
  reasons: HomeTotalReason[];
}

/**
 * The USD value of the account's positions. Counts each pool's supplied side
 * (not net of borrows) and only the pools that have a price.
 */
export const getPositionsUsd = (positions: PoolPosition[]) => {
  let totalUsd = new BigNumber(0);
  let hasPricedPool = false;
  let isFullyPriced = true;

  positions.forEach((position) => {
    const poolUsd = getPoolPositionSummary(position).totalUsd;
    const hasUnpricedRow = (position.blend?.supply || []).some(
      (supplyRow) => supplyRow.usdValue === null,
    );
    if (poolUsd === null) {
      isFullyPriced = false;
      return;
    }
    hasPricedPool = true;
    totalUsd = totalUsd.plus(poolUsd);
    if (hasUnpricedRow) {
      isFullyPriced = false;
    }
  });

  return { totalUsd, hasPricedPool, isFullyPriced };
};

export const getHomeTotal = ({
  tokens,
  positions,
  hasPriceFeed,
  isWaitOver,
}: {
  tokens: HomeTotalTokensPart;
  positions: HomeTotalPositionsPart;
  hasPriceFeed: boolean;
  isWaitOver: boolean;
}): HomeTotal => {
  const isTokensLoading = tokens.status === HomePartStatus.LOADING;
  const isTokensLoaded = tokens.status === HomePartStatus.LOADED;

  // A network that prices no tokens has nothing to add up: the total is zero.
  if (!hasPriceFeed) {
    if (isTokensLoading) {
      return { look: HomeTotalLook.LOADING, totalUsd: null, reasons: [] };
    }
    if (tokens.status === HomePartStatus.FAILED) {
      return {
        look: HomeTotalLook.UNKNOWN,
        totalUsd: null,
        reasons: [HomeTotalReason.TOKENS_FAILED],
      };
    }
    return {
      look: HomeTotalLook.COMPLETE,
      totalUsd: new BigNumber(0),
      reasons: [],
    };
  }

  // An unfunded account holds nothing, whatever the positions say.
  if (isTokensLoaded && tokens.isFunded === false) {
    return {
      look: HomeTotalLook.COMPLETE,
      totalUsd: new BigNumber(0),
      reasons: [],
    };
  }

  const isPositionsCounted = positions.status !== HomePartStatus.NOT_OFFERED;
  const isPositionsLoading =
    isPositionsCounted && positions.status === HomePartStatus.LOADING;
  const isPositionsLoaded =
    isPositionsCounted && positions.status === HomePartStatus.LOADED;
  const positionsUsd = getPositionsUsd(positions.positions);

  const tokensPrices =
    isTokensLoaded && tokens.tokenPrices
      ? getTotalUsd(tokens.tokenPrices, tokens.balances)
      : null;
  const hasTokensPriced = !!tokensPrices?.hasPrices;

  const active = new Set<HomeTotalReason>();
  if (isPositionsLoading) {
    active.add(HomeTotalReason.POSITIONS_LOADING);
  }
  if (isPositionsLoaded && positions.isUpdating) {
    active.add(HomeTotalReason.POSITIONS_UPDATING);
  }
  if (isTokensLoading) {
    active.add(HomeTotalReason.TOKENS_LOADING);
  }
  if (isPositionsCounted && positions.status === HomePartStatus.FAILED) {
    active.add(HomeTotalReason.POSITIONS_FAILED);
  }
  if (isPositionsLoaded && !positionsUsd.isFullyPriced) {
    active.add(HomeTotalReason.POSITIONS_UNPRICED);
  }
  if (isTokensLoaded && !hasTokensPriced) {
    active.add(HomeTotalReason.PRICES_FAILED);
  }
  if (tokens.status === HomePartStatus.FAILED) {
    active.add(HomeTotalReason.TOKENS_FAILED);
  }
  const reasons = Object.values(HomeTotalReason).filter((reason) =>
    active.has(reason),
  );

  const isOnePartLoading =
    (isTokensLoading && isPositionsLoading) ||
    (isTokensLoading && !isPositionsCounted);
  const isExactlyOneLoading = isTokensLoading !== isPositionsLoading;
  if (isOnePartLoading || (isExactlyOneLoading && !isWaitOver)) {
    return { look: HomeTotalLook.LOADING, totalUsd: null, reasons: [] };
  }

  // Only parts that contributed a priced amount make a figure.
  const shouldCountTokens = hasTokensPriced;
  const shouldCountPositions = isPositionsLoaded && positionsUsd.hasPricedPool;
  let totalUsd: BigNumber | null = null;
  if (shouldCountTokens || shouldCountPositions) {
    totalUsd = new BigNumber(0);
    if (shouldCountTokens && tokensPrices) {
      totalUsd = totalUsd.plus(tokensPrices.totalUsd);
    }
    if (shouldCountPositions) {
      totalUsd = totalUsd.plus(positionsUsd.totalUsd);
    }
  }

  if (reasons.length === 0) {
    return { look: HomeTotalLook.COMPLETE, totalUsd, reasons };
  }
  if (
    active.has(HomeTotalReason.POSITIONS_LOADING) ||
    active.has(HomeTotalReason.POSITIONS_UPDATING) ||
    active.has(HomeTotalReason.TOKENS_LOADING)
  ) {
    return { look: HomeTotalLook.PARTIAL_LOADING, totalUsd, reasons };
  }
  return {
    look: totalUsd === null ? HomeTotalLook.UNKNOWN : HomeTotalLook.PARTIAL,
    totalUsd,
    reasons,
  };
};

/** "$--" when there is no figure, else the USD amount. */
export const formatHomeTotal = (total: HomeTotal): string =>
  total.totalUsd === null
    ? `$${NO_FIAT_VALUE}`
    : formatFiatAmount(total.totalUsd.toString());

/**
 * What an account-list row shows for its total, plain (no marker). Null means
 * the row is still loading and shimmers: the total is loading, or only partly
 * counted with no figure yet. A total with no figure to show is "--".
 */
export const getAccountRowLabel = (total: HomeTotal): string | null => {
  if (total.look === HomeTotalLook.LOADING) {
    return null;
  }
  if (total.totalUsd === null) {
    return total.look === HomeTotalLook.PARTIAL_LOADING ? null : NO_FIAT_VALUE;
  }
  return formatFiatAmount(total.totalUsd.toString());
};
