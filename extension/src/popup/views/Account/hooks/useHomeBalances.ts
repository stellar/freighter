import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "react-redux";
import { captureException } from "@sentry/browser";

import { ApiTokenPrices } from "@shared/api/types";
import { AssetType } from "@shared/api/types/account-balance";
import { BalanceMap } from "@shared/api/types/backend-api";
import { NetworkDetails } from "@shared/constants/stellar";
import { isCacheValid, isError } from "helpers/request";
import { isMainnet } from "helpers/stellar";
import {
  AccountBalances,
  keepBlockaidVerdicts,
  useGetBalances,
} from "helpers/hooks/useGetBalances";
import { useGetTokenPrices } from "helpers/hooks/useGetTokenPrices";
import { AppState } from "popup/App";
import {
  HOME_REQUEST_TIMEOUT_MS,
  HOME_SCAN_SINGLE_FLIGHT_MS,
} from "popup/constants/home";
import { balancesSelector, tokenPricesSelector } from "popup/ducks/cache";
import { waitForRemoteConfig } from "popup/ducks/remoteConfig";
import { getBalanceCanonicalKey } from "popup/helpers/balance";
import { sortBalances } from "popup/helpers/account";
import { TimeoutError, withTimeout } from "popup/helpers/withTimeout";
import {
  accountKey,
  HomeSectionStatus,
} from "popup/views/Account/hooks/homeSection";
import {
  HomePollTrigger,
  useHomePoll,
} from "popup/views/Account/hooks/useHomePoll";
import { useRefreshHistory } from "popup/views/Account/hooks/useRefreshHistory";

export interface HomeBalances {
  status: HomeSectionStatus;
  /** The last good balances, of the account on screen only. */
  balances: AccountBalances | null;
  /**
   * The last good prices. Null when the price read failed and none has
   * landed yet; undefined off mainnet, which has no prices.
   */
  tokenPrices: ApiTokenPrices | null | undefined;
  /** A read with the Blockaid scan has landed since the load's first one. */
  isScanAppended: boolean;
}

const NOTHING_LANDED: HomeBalances = {
  status: HomeSectionStatus.IDLE,
  balances: null,
  tokenPrices: undefined,
  isScanAppended: false,
};

const LOADING: HomeBalances = {
  ...NOTHING_LANDED,
  status: HomeSectionStatus.LOADING,
};

/**
 * The tokens the section last showed for each account, per store. The cache
 * holds every token the account has, hidden ones too, and which ones are
 * hidden takes a read: Home starts from the cached tokens it has shown, and
 * one it hasn't (hidden, or new since) waits for the read.
 */
const shownTokensByStore = new WeakMap<object, Map<string, Set<string>>>();

const getShownTokens = (store: object) => {
  let shownTokens = shownTokensByStore.get(store);
  if (!shownTokens) {
    shownTokens = new Map();
    shownTokensByStore.set(store, shownTokens);
  }
  return shownTokens;
};

/**
 * Tells two reads' balances apart: each token with its total, in any order.
 */
export const getBalancesSignature = (balances: AssetType[]) =>
  balances
    .map((balance) => `${getBalanceCanonicalKey(balance)}:${balance.total}`)
    .sort()
    .join(",");

/** The canonical keys of the tokens in the cached balances for `account`. */
const getCachedTokenKeys = (state: AppState, account: Account) =>
  new Set(
    sortBalances(
      balancesSelector(state)[account.networkDetails.network]?.[
        account.publicKey
      ]?.balances ?? null,
    ).map(getBalanceCanonicalKey),
  );

const getCacheEntry = (state: AppState, account: Account) =>
  balancesSelector(state)[account.networkDetails.network]?.[account.publicKey];

/**
 * The state a load starts from, when the caller allows the cache: the cached
 * balances and prices for the account, whoever cached them (Home, or a send
 * or a deposit that read them again), while both are fresh and the section
 * has shown the account before; else loading. A return to Home thus shows
 * its figures from the first render, with no loading state, while the
 * cached read formats them again.
 */
const getFirstState = (
  state: AppState,
  shownTokens: Set<string> | undefined,
  account: Account,
  canUseCache: boolean,
): HomeBalances => {
  const entry = getCacheEntry(state, account);
  if (!canUseCache || !shownTokens || !entry || !isCacheValid(entry)) {
    return LOADING;
  }
  let tokenPrices: HomeBalances["tokenPrices"];
  if (isMainnet(account.networkDetails)) {
    const cachedPrices =
      tokenPricesSelector(state)[account.networkDetails.networkPassphrase]?.[
        account.publicKey
      ];
    if (!cachedPrices || !isCacheValid(cachedPrices)) {
      return LOADING;
    }
    const { updatedAt: _updatedAt, ...prices } = cachedPrices;
    tokenPrices = prices as ApiTokenPrices;
  }
  const allTokens = sortBalances(entry.balances ?? null);
  const shown = allTokens.filter((balance) =>
    shownTokens.has(getBalanceCanonicalKey(balance)),
  );
  return {
    status: HomeSectionStatus.LOADED,
    balances: {
      isFunded: entry.isFunded,
      subentryCount: entry.subentryCount,
      error: entry.error,
      localOnlyTokenIds: entry.localOnlyTokenIds,
      balances: shown,
      unfilteredBalances: allTokens,
    },
    tokenPrices,
    isScanAppended: false,
  };
};

/** `list` keyed by canonical key, as the balances map is. */
const toBalanceMap = (list: AssetType[]) =>
  Object.fromEntries(
    list.map((balance) => [getBalanceCanonicalKey(balance), balance]),
  ) as BalanceMap;

/**
 * `current` with each token's Blockaid verdict from `scanned`: a scanned read
 * that newer unscanned reads overtook, or the cached balances. The amounts
 * and tokens stay.
 */
const withScanVerdicts = (
  current: AccountBalances,
  scanned: AssetType[],
): AccountBalances => {
  const verdicts = toBalanceMap(scanned);
  const keep = (list: AssetType[]) =>
    Object.values(
      keepBlockaidVerdicts(toBalanceMap(list), verdicts) ?? {},
    ) as AssetType[];
  return {
    ...current,
    balances: keep(current.balances),
    unfilteredBalances:
      current.unfilteredBalances && keep(current.unfilteredBalances),
  };
};

/** A failed price read keeps the last good prices. */
const keepGoodPrices = (
  fresh: HomeBalances["tokenPrices"],
  last: HomeBalances["tokenPrices"],
) => (fresh === null && last ? last : fresh);

const noop = () => {};

interface Account {
  key: string;
  publicKey: string;
  networkDetails: NetworkDetails;
}

/**
 * Home's balances and token prices, as one section with its own state.
 *
 * The load reads the balances with the Blockaid scan skipped, and their
 * prices, and lands both in one update; on mainnet a scanned read follows.
 * A load served from the cache is followed by a refresh round instead, so a
 * return to Home shows the cached figures at once and then current ones; it
 * starts from what the section last showed, when nothing was read since.
 *
 * Every 15 s a refresh round re-reads both, in one update. Poll rounds scan
 * on every other round, so the scan runs once per 30 s, as before; the
 * rounds between keep each token's last verdict (`useGetBalances` carries it
 * over, in the cache too). A scanned round that fails keeps the next one
 * scanned, and an unscanned read that brings a token with no verdict yet is
 * scanned again at once. A scanned round whose read times out (a hung scan)
 * reads the balances again unscanned, in the same round, and lands them with
 * the last verdicts, so a hanging scan doesn't stop the balances updating;
 * the round still counts as a failed scan. (The load's first read already
 * skips the scan, so a hanging scan never keeps the first balances off
 * screen.) A reconnect and `refresh` always scan; the re-read for a deposit
 * or a withdrawal that Positions now show (`refreshForPositionChange`) reads
 * as a round between scans does. None of them starts a scan while another
 * started less than 30 s ago is still running, a timed-out one included; one
 * running longer (a hung request) doesn't hold the scanned rounds back. A
 * round that fails keeps the last good balances and prices, and one whose
 * balances changed re-reads History (but for that re-read, whose caller
 * reads History itself). Every read
 * times out after 15 s, and a result is dropped unless the account on screen
 * is still the one it was read for. A scanned read that finishes after its
 * timeout still lands, by the same rules, when the account is the one on
 * screen and no newer read has landed; when only newer unscanned reads have,
 * its verdicts go onto their balances.
 */
export const useHomeBalances = ({
  publicKey,
  networkDetails,
  useCache,
  isOnline,
}: {
  publicKey: string | null;
  networkDetails: NetworkDetails | null;
  /** False after an account switch: the new account's cache isn't shown. */
  useCache: boolean;
  isOnline: boolean;
}): HomeBalances & {
  refresh: () => Promise<void>;
  refreshForPositionChange: () => Promise<void>;
} => {
  const store = useStore<AppState>();
  const { fetchData: fetchBalances } = useGetBalances({
    showHidden: false,
    includeIcons: false,
  });
  const { fetchData: fetchTokenPrices } = useGetTokenPrices();
  const refreshHistory = useRefreshHistory();
  // Both hand out a new `fetchData` on every render, so the reads below take
  // them from here, and no timer or effect starts over on a render.
  const fetchBalancesRef = useRef(fetchBalances);
  fetchBalancesRef.current = fetchBalances;
  const fetchTokenPricesRef = useRef(fetchTokenPrices);
  fetchTokenPricesRef.current = fetchTokenPrices;

  const key =
    publicKey && networkDetails
      ? accountKey(networkDetails.network, publicKey)
      : null;
  // The account on screen, which a read checks before it lands.
  const accountRef = useRef<Account | null>(null);
  accountRef.current =
    key && publicKey && networkDetails
      ? { key, publicKey, networkDetails }
      : null;
  const useCacheRef = useRef(useCache);
  useCacheRef.current = useCache;

  const [section, setSection] = useState<{
    key: string | null;
    value: HomeBalances;
  }>({ key: null, value: NOTHING_LANDED });
  // Set with the state, so two results landing before the next render build
  // on each other.
  const sectionRef = useRef(section);
  // Reads are numbered as they start, and one that started before a read
  // that already landed is dropped: a slow poll round can't put back older
  // balances than a `refresh` that finished first.
  const readCountRef = useRef(0);
  const newestLandedRef = useRef(0);
  const newestScanLandedRef = useRef(0);
  const signatureRef = useRef<{ key: string; signature: string } | null>(null);
  const shouldNextPollScanRef = useRef(true);
  // Scanned reads still running, a timed-out one included (it may land
  // late), with when each started.
  const scansInFlightRef = useRef(new Map<Promise<unknown>, number>());
  /** Whether a scan started less than 30 s ago is still running. */
  const isScanRunning = useCallback(
    () =>
      Array.from(scansInFlightRef.current.values()).some(
        (startedAt) => Date.now() - startedAt < HOME_SCAN_SINGLE_FLIGHT_MS,
      ),
    [],
  );

  const land = useCallback(
    (
      startKey: string,
      readNumber: number,
      change: (current: HomeBalances) => HomeBalances,
      /** The read's balances, when it was scanned. */
      scanned?: AccountBalances,
    ) => {
      if (accountRef.current?.key !== startKey) {
        return false;
      }
      if (readNumber < newestLandedRef.current) {
        // Newer unscanned reads landed first: the scan's verdicts go onto
        // their balances, which stay.
        const shown = sectionRef.current;
        if (
          scanned &&
          readNumber > newestScanLandedRef.current &&
          shown.key === startKey &&
          shown.value.balances
        ) {
          newestScanLandedRef.current = readNumber;
          const next = {
            key: startKey,
            value: {
              ...shown.value,
              balances: withScanVerdicts(
                shown.value.balances,
                scanned.unfilteredBalances ?? scanned.balances,
              ),
              isScanAppended: true,
            },
          };
          sectionRef.current = next;
          setSection(next);
        }
        return false;
      }
      newestLandedRef.current = readNumber;
      if (scanned) {
        newestScanLandedRef.current = readNumber;
      }
      const current =
        sectionRef.current.key === startKey
          ? sectionRef.current.value
          : NOTHING_LANDED;
      const next = { key: startKey, value: change(current) };
      sectionRef.current = next;
      setSection(next);
      if (next.value.balances) {
        getShownTokens(store).set(
          startKey,
          new Set(next.value.balances.balances.map(getBalanceCanonicalKey)),
        );
      }
      return true;
    },
    [store],
  );

  /** Whether `balances` differ from the last ones landed for the account. */
  const hasBalancesChanged = useCallback(
    (startKey: string, balances: AccountBalances) => {
      const signature = getBalancesSignature(
        balances.unfilteredBalances ?? balances.balances,
      );
      const last = signatureRef.current;
      signatureRef.current = { key: startKey, signature };
      return last?.key === startKey && last.signature !== signature;
    },
    [],
  );

  const readBalances = useCallback(
    async (
      account: Account,
      {
        useCache: canUseCache = false,
        shouldSkipScan = false,
        onLate,
      }: {
        useCache?: boolean;
        shouldSkipScan?: boolean;
        /**
         * Called with a result that arrives after the timeout ended the
         * wait, so a read the caller still wants isn't lost to it.
         */
        onLate?: (balances: AccountBalances) => void;
      },
    ) => {
      const read = fetchBalancesRef.current(
        account.publicKey,
        isMainnet(account.networkDetails),
        account.networkDetails,
        canUseCache,
        shouldSkipScan,
      );
      if (!shouldSkipScan) {
        const scansInFlight = scansInFlightRef.current;
        scansInFlight.set(read, Date.now());
        read
          .finally(() => {
            scansInFlight.delete(read);
          })
          .catch(noop);
      }
      let result: Awaited<typeof read>;
      try {
        result = await withTimeout(
          read,
          HOME_REQUEST_TIMEOUT_MS,
          "Home balances",
        );
      } catch (error) {
        if (onLate && error instanceof TimeoutError) {
          read.then((late) => {
            if (!isError<AccountBalances>(late)) {
              onLate(late);
            }
          }, noop);
        }
        throw error;
      }
      if (isError<AccountBalances>(result)) {
        throw result;
      }
      return result;
    },
    [],
  );

  const readPrices = useCallback(
    async (
      account: Account,
      balances: AccountBalances,
      canUseCache: boolean,
    ): Promise<HomeBalances["tokenPrices"]> => {
      if (!isMainnet(account.networkDetails)) {
        return undefined;
      }
      try {
        const { tokenPrices } = await withTimeout(
          fetchTokenPricesRef.current({
            publicKey: account.publicKey,
            balances: balances.balances,
            networkDetails: account.networkDetails,
            useCache: canUseCache,
          }),
          HOME_REQUEST_TIMEOUT_MS,
          "Home token prices",
        );
        return tokenPrices;
      } catch (error) {
        // A timeout: `fetchTokenPrices` reports its own failures.
        captureException(`Error reading token prices on Home - ${error}`);
        return null;
      }
    },
    [],
  );

  /**
   * Balances, then their prices, landed in one update. Resolves to whether a
   * scanned balances read succeeded.
   */
  const refreshRound = useCallback(
    async (
      account: Account,
      {
        shouldScan: wantsScan,
        shouldSkipHistoryOnChange = false,
        shouldRefreshHistory = false,
      }: {
        shouldScan: boolean;
        /**
         * Leaves History alone when the balances changed: the load's
         * follow-up round, and a position change's re-read, whose caller
         * reads History itself.
         */
        shouldSkipHistoryOnChange?: boolean;
        /** Reads History whether or not the balances changed. */
        shouldRefreshHistory?: boolean;
      },
    ) => {
      // A recent scan still running isn't stacked on: the round reads
      // unscanned.
      const shouldScan = wantsScan && !isScanRunning();
      readCountRef.current += 1;
      const readNumber = readCountRef.current;
      let isScanned = shouldScan;
      let isHistoryRefreshed = false;
      /**
       * Reads the prices for `balances`, then lands both. Resolves to whether
       * they landed and the balances differ from the last ones landed.
       */
      const landRound = async (
        balances: AccountBalances,
        isScannedRead: boolean,
        landNumber = readNumber,
      ) => {
        const tokenPrices = await readPrices(account, balances, false);
        // A scan that reached the cache while an unscanned read waited for
        // its prices holds newer verdicts than the ones the read copied.
        const cached = getCacheEntry(store.getState(), account)?.balances;
        const shown =
          isScannedRead || !cached
            ? balances
            : withScanVerdicts(balances, sortBalances(cached));
        const hasLanded = land(
          account.key,
          landNumber,
          (current) => ({
            status: HomeSectionStatus.LOADED,
            balances: shown,
            tokenPrices: keepGoodPrices(tokenPrices, current.tokenPrices),
            isScanAppended: isScannedRead || current.isScanAppended,
          }),
          isScannedRead ? balances : undefined,
        );
        return hasLanded && hasBalancesChanged(account.key, balances);
      };
      /** A scanned read that outlasts the timeout lands like any other. */
      const landLate = (balances: AccountBalances) => {
        landRound(balances, true).then((hasChanged) => {
          if (hasChanged && !shouldSkipHistoryOnChange) {
            refreshHistory(account.publicKey, account.networkDetails);
          }
        }, noop);
      };
      try {
        const verdictKeys = shouldScan
          ? null
          : getCachedTokenKeys(store.getState(), account);
        let balances: AccountBalances;
        let landNumber = readNumber;
        try {
          balances = await readBalances(account, {
            shouldSkipScan: !shouldScan,
            onLate: shouldScan ? landLate : undefined,
          });
        } catch (error) {
          if (!shouldScan || !(error instanceof TimeoutError)) {
            throw error;
          }
          // A hung scan doesn't hold the balances back: the round reads them
          // again unscanned, with the last verdicts, and still counts as a
          // failed scan. The hung scan stays in flight and lands its verdicts
          // late; this read starts after it, so its balances are the newer.
          captureException(`Error refreshing balances on Home - ${error}`);
          isScanned = false;
          readCountRef.current += 1;
          landNumber = readCountRef.current;
          balances = await readBalances(account, { shouldSkipScan: true });
        }
        // A token new since the last scan has no verdict to carry over, and
        // the default it came with reads as benign, in the cache too.
        if (
          verdictKeys &&
          !isScanRunning() &&
          (balances.unfilteredBalances ?? balances.balances).some(
            (balance) => !verdictKeys.has(getBalanceCanonicalKey(balance)),
          )
        ) {
          isScanned = true;
          balances = await readBalances(account, { onLate: landLate });
        }
        const hasChanged = await landRound(balances, isScanned, landNumber);
        if (
          (hasChanged && !shouldSkipHistoryOnChange) ||
          (shouldRefreshHistory && !isHistoryRefreshed)
        ) {
          isHistoryRefreshed = true;
          refreshHistory(account.publicKey, account.networkDetails);
        }
        return isScanned;
      } catch (error) {
        // The last good balances and prices stay, and so does an error
        // status when nothing has loaded yet.
        captureException(`Error refreshing balances on Home - ${error}`);
        if (shouldRefreshHistory && !isHistoryRefreshed) {
          refreshHistory(account.publicKey, account.networkDetails);
        }
        return false;
      }
    },
    [
      store,
      isScanRunning,
      readBalances,
      readPrices,
      land,
      hasBalancesChanged,
      refreshHistory,
    ],
  );

  const load = useCallback(
    async (account: Account, canUseCache: boolean) => {
      await waitForRemoteConfig(store);
      const isServedFromCache =
        canUseCache &&
        isCacheValid(
          balancesSelector(store.getState())[account.networkDetails.network]?.[
            account.publicKey
          ],
        );

      readCountRef.current += 1;
      const readNumber = readCountRef.current;
      let balances: AccountBalances;
      try {
        balances = await readBalances(account, {
          useCache: canUseCache,
          shouldSkipScan: true,
        });
      } catch (error) {
        captureException(`Error loading balances on Home - ${error}`);
        land(account.key, readNumber, (current) =>
          current.balances
            ? current
            : { ...current, status: HomeSectionStatus.ERROR },
        );
        return;
      }
      const tokenPrices = await readPrices(account, balances, true);
      if (
        !land(account.key, readNumber, (current) => ({
          status: HomeSectionStatus.LOADED,
          balances,
          tokenPrices: keepGoodPrices(tokenPrices, current.tokenPrices),
          isScanAppended: false,
        }))
      ) {
        return;
      }
      hasBalancesChanged(account.key, balances);

      if (isServedFromCache) {
        await refreshRound(account, {
          shouldScan: true,
          shouldSkipHistoryOnChange: true,
        });
        return;
      }
      if (!isMainnet(account.networkDetails)) {
        return;
      }
      // Now that the balances are on screen, read them again with the
      // Blockaid scan, which takes seconds for an account holding tokens.
      readCountRef.current += 1;
      const scanNumber = readCountRef.current;
      const landScanned = (scanned: AccountBalances) => {
        if (
          land(
            account.key,
            scanNumber,
            (current) => ({
              ...current,
              balances: scanned,
              isScanAppended: true,
            }),
            scanned,
          )
        ) {
          hasBalancesChanged(account.key, scanned);
        }
      };
      try {
        landScanned(await readBalances(account, { onLate: landScanned }));
      } catch (error) {
        captureException(`Error fetching scanned balances on Home - ${error}`);
      }
    },
    [store, readBalances, readPrices, land, hasBalancesChanged, refreshRound],
  );

  const pollRead = useCallback(
    async (trigger: HomePollTrigger) => {
      const account = accountRef.current;
      if (!account) {
        return;
      }
      if (trigger !== HomePollTrigger.POLL) {
        await refreshRound(account, {
          shouldScan: true,
          shouldRefreshHistory: true,
        });
        return;
      }
      const hasScanned = await refreshRound(account, {
        shouldScan: shouldNextPollScanRef.current,
      });
      // Only a scanned read that succeeded lets the next round skip the scan.
      if (accountRef.current?.key === account.key) {
        shouldNextPollScanRef.current = !hasScanned;
      }
    },
    [refreshRound],
  );

  const { track } = useHomePoll({
    pollKey: key,
    isEnabled: key !== null,
    isOnline,
    read: pollRead,
  });

  useEffect(() => {
    const account = accountRef.current;
    if (!account) {
      return;
    }
    shouldNextPollScanRef.current = true;
    const first = {
      key: account.key,
      value: getFirstState(
        store.getState(),
        getShownTokens(store).get(account.key),
        account,
        useCacheRef.current,
      ),
    };
    sectionRef.current = first;
    setSection(first);
    track(load(account, useCacheRef.current));
  }, [key, store, load, track]);

  const refresh = useCallback(async () => {
    const account = accountRef.current;
    if (account) {
      await refreshRound(account, { shouldScan: true });
    }
  }, [refreshRound]);

  /**
   * Re-reads the balances and their prices for a deposit or a withdrawal
   * that Positions now show, as a poll round between scans does: the change
   * moved the account's tokens too. History is the caller's to read. Settles
   * once the read has landed or failed, or the account has changed.
   */
  const refreshForPositionChange = useCallback(async () => {
    const account = accountRef.current;
    if (account) {
      await refreshRound(account, {
        shouldScan: false,
        shouldSkipHistoryOnChange: true,
      });
    }
  }, [refreshRound]);

  // Until the load's effect has run, its first state is already what shows.
  let shown = NOTHING_LANDED;
  if (section.key === key) {
    shown = section.value;
  } else if (accountRef.current) {
    shown = getFirstState(
      store.getState(),
      getShownTokens(store).get(accountRef.current.key),
      accountRef.current,
      useCache,
    );
  }

  return { ...shown, refresh, refreshForPositionChange };
};
