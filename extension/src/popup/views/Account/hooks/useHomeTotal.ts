import { useEffect, useMemo, useState } from "react";

import { HOME_TOTAL_WAIT_MS } from "popup/constants/home";
import {
  getHomeTotal,
  HomePartStatus,
  HomeTotal,
  HomeTotalPositionsPart,
  HomeTotalTokensPart,
} from "popup/helpers/homeTotal";
import { HomeSectionStatus } from "popup/views/Account/hooks/homeSection";
import { HomeBalances } from "popup/views/Account/hooks/useHomeBalances";
import { HomePositions } from "popup/views/Account/hooks/useHomePositions";

const toPartStatus = (status: HomeSectionStatus): HomePartStatus => {
  if (status === HomeSectionStatus.LOADED) {
    return HomePartStatus.LOADED;
  }
  return status === HomeSectionStatus.ERROR
    ? HomePartStatus.FAILED
    : HomePartStatus.LOADING;
};

/** The balances section as the total's tokens part. */
export const toTokensPart = (b: HomeBalances): HomeTotalTokensPart => ({
  status: toPartStatus(b.status),
  balances: b.balances?.balances ?? [],
  isFunded: b.balances ? b.balances.isFunded : null,
  tokenPrices: b.tokenPrices,
});

/**
 * The positions section as the total's positions part. On a network where
 * Earn has a pool, flags still loading count as positions still loading:
 * whether they're offered isn't known yet.
 */
export const toPositionsPart = ({
  section,
  isOffered,
  isFlagsReady,
  isEarnNetwork,
}: {
  section: HomePositions;
  isOffered: boolean;
  isFlagsReady: boolean;
  isEarnNetwork: boolean;
}): HomeTotalPositionsPart => {
  if (isEarnNetwork && !isFlagsReady) {
    return { status: HomePartStatus.LOADING, positions: [], isUpdating: false };
  }
  if (!isOffered) {
    return {
      status: HomePartStatus.NOT_OFFERED,
      positions: [],
      isUpdating: false,
    };
  }
  return {
    status: toPartStatus(section.status),
    positions: section.positions?.positions ?? [],
    isUpdating: section.isUpdating,
  };
};

/**
 * Home's total. On a fresh load it shimmers until one part lands, then waits
 * up to `HOME_TOTAL_WAIT_MS` for the other before it shows a partial figure.
 * The wait starts when the first part leaves "loading" for `accountKey`, and
 * starts over for a new key.
 */
export const useHomeTotal = ({
  accountKey,
  tokens,
  positions,
  hasPriceFeed,
}: {
  accountKey: string | null;
  tokens: HomeTotalTokensPart;
  positions: HomeTotalPositionsPart;
  hasPriceFeed: boolean;
}): HomeTotal => {
  const hasPartLanded =
    tokens.status !== HomePartStatus.LOADING ||
    positions.status !== HomePartStatus.LOADING;
  // The account whose wait has started, and the one whose wait is over.
  const [startedKey, setStartedKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);

  // A wait started or ended for this key before a switch away doesn't count
  // when the switch comes back to it.
  useEffect(() => {
    setStartedKey((started) => (started === accountKey ? started : null));
    setOverKey((over) => (over === accountKey ? over : null));
  }, [accountKey]);

  useEffect(() => {
    if (accountKey !== null && hasPartLanded) {
      setStartedKey((started) =>
        started === accountKey ? started : accountKey,
      );
    }
  }, [accountKey, hasPartLanded]);

  useEffect(() => {
    if (accountKey === null || startedKey !== accountKey) {
      return undefined;
    }
    const timer = setTimeout(() => setOverKey(accountKey), HOME_TOTAL_WAIT_MS);
    return () => clearTimeout(timer);
  }, [accountKey, startedKey]);

  const isWaitOver = accountKey !== null && overKey === accountKey;

  return useMemo(
    () => getHomeTotal({ tokens, positions, hasPriceFeed, isWaitOver }),
    [tokens, positions, hasPriceFeed, isWaitOver],
  );
};
