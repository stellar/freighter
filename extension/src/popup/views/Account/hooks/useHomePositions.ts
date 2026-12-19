import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import { captureException } from "@sentry/browser";

import { AccountPositions } from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import {
  getCachedPositions,
  useGetPositions,
} from "helpers/hooks/useGetPositions";
import { AppDispatch, AppState } from "popup/App";
import {
  AWAITED_POSITION_CHANGE_POLL_MS,
  hasPositionChangeLanded,
} from "popup/components/earn/helpers/awaitedPositionChange";
import {
  awaitedPositionChangeSelector,
  saveAwaitedPositionChange,
} from "popup/ducks/earn";
import {
  accountKey,
  HomeSectionStatus,
} from "popup/views/Account/hooks/homeSection";
import { useHomePoll } from "popup/views/Account/hooks/useHomePoll";
import { useRefreshHistory } from "popup/views/Account/hooks/useRefreshHistory";

export interface HomePositions {
  /** A cached copy on screen counts as loaded. */
  status: HomeSectionStatus;
  /** The last good positions, of the account on screen only. */
  positions: AccountPositions | null;
  /**
   * A deposit or withdrawal is awaited for the account and network on
   * screen: its positions may not show it yet.
   */
  isUpdating: boolean;
}

type SectionValue = Omit<HomePositions, "isUpdating">;

const NOTHING_LANDED: SectionValue = {
  status: HomeSectionStatus.IDLE,
  positions: null,
};

interface Account {
  key: string;
  publicKey: string;
  networkDetails: NetworkDetails;
}

/**
 * The state a load starts from: the cached copy when there is one for the
 * account and the caller allows it, shown as loaded, else loading.
 */
const getFirstState = (
  state: AppState,
  account: Account,
  canUseCache: boolean,
): SectionValue => {
  const cached = canUseCache ? getCachedPositions(state, account) : null;
  return cached
    ? { status: HomeSectionStatus.LOADED, positions: cached }
    : { status: HomeSectionStatus.LOADING, positions: null };
};

/**
 * Home's positions, as one section with its own state.
 *
 * Every open reads them fresh. A copy cached in the last 3 minutes shows at
 * once, with no loading state, and the fresh read replaces it; after an
 * account switch (`useCache` false) the load waits for its read instead.
 * The section re-reads every 15 s on its own; a read that fails keeps the
 * positions on screen, and the error status shows only while nothing has
 * loaded for the account. Nothing is read while positions aren't offered;
 * the load runs once they are.
 *
 * After a deposit or a withdrawal the section re-reads every 3 s until the
 * change shows or the wait expires. Once it shows, History is read again
 * once, and Home's balances too, which the wait ends on.
 * `refreshPositionData` re-reads positions and History side by side, for a
 * position screen that opens. A result is dropped unless the account on
 * screen is still the one it was read for.
 */
export const useHomePositions = ({
  publicKey,
  networkDetails,
  useCache,
  isOnline,
  isOffered,
  refreshBalances,
}: {
  publicKey: string | null;
  networkDetails: NetworkDetails | null;
  /** False after an account switch: the new account's cache isn't shown. */
  useCache: boolean;
  isOnline: boolean;
  /** Whether Home shows positions (`canShowPositionsSelector`). */
  isOffered: boolean;
  /**
   * Re-reads Home's balances (`useHomeBalances`' `refreshForPositionChange`),
   * settling once they have landed or failed.
   */
  refreshBalances: () => Promise<void>;
}): HomePositions & { refreshPositionData: () => Promise<void> } => {
  const store = useStore<AppState>();
  const reduxDispatch = useDispatch<AppDispatch>();
  const awaitedChange = useSelector(awaitedPositionChangeSelector);
  // Every positions read here hits the network: the load shows the cached
  // copy itself (`getCachedPositions`) while its fresh read runs.
  const { fetchData: fetchPositions } = useGetPositions({ useCache: false });
  const fetchPositionsRef = useRef(fetchPositions);
  fetchPositionsRef.current = fetchPositions;
  // Keeps its identity across renders, so the effect that follows a position
  // change doesn't start over on every render.
  const refreshHistory = useRefreshHistory();
  const refreshBalancesRef = useRef(refreshBalances);
  refreshBalancesRef.current = refreshBalances;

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
  const isOfferedRef = useRef(isOffered);
  isOfferedRef.current = isOffered;

  const [section, setSection] = useState<{
    key: string | null;
    value: SectionValue;
  }>({ key: null, value: NOTHING_LANDED });
  // Set with the state, so two results landing before the next render build
  // on each other.
  const sectionRef = useRef(section);

  // Several readers write positions here, and they overlap: the load, the
  // 15 s poll, the position change follow-up below, and the re-read when a
  // position screen opens (`refreshPositionData`). A slow reader could put
  // back older positions than a faster one already showed. So every
  // positions read is numbered when it starts, and every write carries the
  // positions of the read that started last. Only a read for the account on
  // screen counts: a late read for another one would otherwise reset the
  // newest, and let an older read for this account land over a newer one.
  const positionsReadCountRef = useRef(0);
  const newestPositionsRef = useRef<{
    account: string;
    readNumber: number;
    positions: AccountPositions;
  } | null>(null);

  const readPositions = useCallback(async (account: Account) => {
    positionsReadCountRef.current += 1;
    const readNumber = positionsReadCountRef.current;
    const positions = await fetchPositionsRef.current({
      publicKey: account.publicKey,
      networkDetails: account.networkDetails,
      useCache: false,
    });
    const newest = newestPositionsRef.current;
    if (
      accountRef.current?.key === account.key &&
      (!newest ||
        newest.account !== account.key ||
        readNumber > newest.readNumber)
    ) {
      newestPositionsRef.current = {
        account: account.key,
        readNumber,
        positions,
      };
    }
    return positions;
  }, []);

  const land = useCallback(
    (startKey: string, change: (current: SectionValue) => SectionValue) => {
      if (accountRef.current?.key !== startKey || !isOfferedRef.current) {
        return false;
      }
      const current =
        sectionRef.current.key === startKey
          ? sectionRef.current.value
          : NOTHING_LANDED;
      const next = { key: startKey, value: change(current) };
      sectionRef.current = next;
      setSection(next);
      return true;
    },
    [],
  );

  /** A good read lands, carrying the newest-started read's positions. */
  const landPositions = useCallback(
    (startKey: string, positions: AccountPositions) =>
      land(startKey, () => {
        const newest = newestPositionsRef.current;
        return {
          status: HomeSectionStatus.LOADED,
          positions:
            newest?.account === startKey ? newest.positions : positions,
        };
      }),
    [land],
  );

  const load = useCallback(
    async (account: Account) => {
      try {
        landPositions(account.key, await readPositions(account));
      } catch (error) {
        // A copy on screen stays, as on a failed poll; with none the section
        // says it couldn't load.
        captureException(`Error loading positions on Home - ${error}`);
        land(account.key, (current) =>
          current.positions
            ? current
            : { ...current, status: HomeSectionStatus.ERROR },
        );
      }
    },
    [readPositions, landPositions, land],
  );

  const pollRead = useCallback(async () => {
    const account = accountRef.current;
    if (!account) {
      return;
    }
    try {
      landPositions(account.key, await readPositions(account));
    } catch (error) {
      // The positions on screen stay, and so does an error status when
      // nothing has loaded yet.
      captureException(`Error refreshing positions on Home - ${error}`);
    }
  }, [readPositions, landPositions]);

  const { track } = useHomePoll({
    pollKey: key,
    isEnabled: key !== null && isOffered,
    isOnline,
    read: pollRead,
  });

  useEffect(() => {
    const account = accountRef.current;
    if (!account || !isOffered) {
      // Offered again later, the section starts over from its first state
      // rather than showing what it held before.
      if (sectionRef.current.key !== null) {
        const cleared = { key: null, value: NOTHING_LANDED };
        sectionRef.current = cleared;
        setSection(cleared);
      }
      return;
    }
    const first = {
      key: account.key,
      value: getFirstState(store.getState(), account, useCacheRef.current),
    };
    sectionRef.current = first;
    setSection(first);
    track(load(account));
  }, [key, isOffered, store, load, track]);

  // Until the load's effect has run, a cached copy is already what shows.
  let shown = NOTHING_LANDED;
  if (isOffered && key) {
    if (section.key === key) {
      shown = section.value;
    } else if (accountRef.current) {
      shown = getFirstState(store.getState(), accountRef.current, useCache);
    }
  }

  // Once this account's positions have loaded (or failed to), follow a
  // deposit or a withdrawal until Positions show it. Positions trail the
  // ledger by a few seconds (see AwaitedPositionChange), so the copy shown at
  // load, cached or freshly read, can still be missing it. Re-read every few
  // seconds, putting each read on screen, until the change shows or the wait
  // expires; the 15 s poll carries on from there. A read that fails, or can't
  // tell, keeps the wait going. Always reads at least once, even after the
  // wait expired: the load's own read may have run before the change was
  // indexed. Once the change shows, History is read again, once, so Activity
  // lists it too, and so are Home's balances: the change moved the account's
  // tokens as well, and when the flow was closed while it processed nothing
  // else reads them before the next poll. Until they land, or fail, the total
  // stays updating rather than adding the new position to the old balances.
  const loadedAccount =
    shown.status === HomeSectionStatus.LOADED ||
    shown.status === HomeSectionStatus.ERROR
      ? key
      : null;

  useEffect(() => {
    if (
      !awaitedChange ||
      loadedAccount !==
        accountKey(awaitedChange.network, awaitedChange.publicKey)
    ) {
      return undefined;
    }

    let isCancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      const account = accountRef.current;
      if (!account) {
        return;
      }
      try {
        const positions = await readPositions(account);
        const latest = accountRef.current;
        if (
          isCancelled ||
          latest?.publicKey !== awaitedChange.publicKey ||
          latest.networkDetails.network !== awaitedChange.network
        ) {
          return;
        }
        landPositions(latest.key, positions);
        if (
          hasPositionChangeLanded(
            positions,
            awaitedChange,
            latest.networkDetails,
          )
        ) {
          refreshHistory(latest.publicKey, latest.networkDetails);
          await refreshBalancesRef.current();
          // Moved on (another account on screen, or another change
          // awaited), the wait is left to the follow-up that took over: an
          // account's starts over when it is back on screen.
          if (!isCancelled) {
            reduxDispatch(saveAwaitedPositionChange(null));
          }
          return;
        }
      } catch {
        // `fetchPositions` has reported it; the next read may well succeed.
        if (isCancelled) {
          return;
        }
      }
      if (Date.now() >= awaitedChange.expiresAt) {
        reduxDispatch(saveAwaitedPositionChange(null));
        return;
      }
      timer = setTimeout(check, AWAITED_POSITION_CHANGE_POLL_MS);
    };

    check();
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [
    awaitedChange,
    loadedAccount,
    readPositions,
    landPositions,
    reduxDispatch,
    refreshHistory,
  ]);

  /**
   * Re-read positions and the account's History as a position screen
   * opens, so its figures and Activity (built from the History cache) are
   * current. The two reads run side by side and land on their own: positions
   * onto the section, through the numbered reads above, so an older read
   * landing later can't put back older figures; History into its cache. The
   * screen keeps what it shows until then, and a read that fails changes
   * nothing.
   */
  const refreshPositionData = useCallback(async () => {
    const account = accountRef.current;
    if (!account) {
      return;
    }
    await Promise.all([
      isOfferedRef.current
        ? readPositions(account).then(
            (positions) => {
              landPositions(account.key, positions);
            },
            (error) => {
              captureException(
                `Error refreshing a position screen's positions on Home - ${error}`,
              );
            },
          )
        : undefined,
      refreshHistory(account.publicKey, account.networkDetails),
    ]);
  }, [readPositions, landPositions, refreshHistory]);

  const isUpdating = Boolean(
    isOffered &&
    key &&
    awaitedChange &&
    accountKey(awaitedChange.network, awaitedChange.publicKey) === key,
  );

  return { ...shown, isUpdating, refreshPositionData };
};
