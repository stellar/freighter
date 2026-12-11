import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { captureException } from "@sentry/browser";

import { RequestState } from "constants/request";
import { initialState, isError, reducer } from "helpers/request";
import { AccountBalances, useGetBalances } from "helpers/hooks/useGetBalances";
import {
  FetchCollectiblesResult,
  useGetCollectibles,
} from "helpers/hooks/useGetCollectibles";
import {
  FetchPositionsParams,
  getCachedPositions,
  useGetPositions,
} from "helpers/hooks/useGetPositions";
import { isMainnet } from "helpers/stellar";
import { AllowList, ApiTokenPrices } from "@shared/api/types";
import {
  AccountPositions,
  BlendCatalogPool,
  BlendEarnAssetOption,
} from "@shared/api/types/blend";
import {
  AppDataType,
  NeedsReRoute,
  useGetAppData,
} from "helpers/hooks/useGetAppData";
import { NetworkDetails } from "@shared/constants/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { useDispatch, useSelector, useStore } from "react-redux";
import { AppDispatch, AppState } from "popup/App";
import { waitForEarnCatalogNeeded } from "popup/components/earn/helpers/positionsAvailability";
import {
  getCachedEarnOptions,
  getCachedEarnPools,
  readEarnOptions,
  readEarnPools,
} from "popup/components/earn/helpers/earnCatalog";
import { makeAccountActive } from "popup/ducks/accountServices";
import {
  awaitedPositionChangeSelector,
  saveAwaitedPositionChange,
} from "popup/ducks/earn";
import {
  AWAITED_POSITION_CHANGE_POLL_MS,
  hasPositionChangeLanded,
} from "popup/components/earn/helpers/awaitedPositionChange";
import { changeNetwork, saveBackendSettingsAction } from "popup/ducks/settings";
import { useGetTokenPrices } from "helpers/hooks/useGetTokenPrices";
import { useGetHistory } from "helpers/hooks/useGetHistory";
import { loadBackendSettings } from "@shared/api/internal";
import { Collectibles } from "@shared/api/types/types";
import { isCustomNetwork } from "@shared/helpers/stellar";

interface ResolvedAccountData {
  allowList: AllowList;
  type: AppDataType.RESOLVED;
  balances: AccountBalances;
  tokenPrices?: ApiTokenPrices | null;
  networkDetails: NetworkDetails;
  publicKey: string;
  applicationState: APPLICATION_STATE;
  isScanAppended: boolean;
  collectibles: Collectibles;
  /**
   * False until the collectibles request resolves. `collections` is an empty list
   * both before it lands and when the account genuinely owns none, so anything
   * that has to tell those apart -- Home decides where the Collectibles tab's Add
   * action goes from it -- needs this rather than the list length.
   */
  hasLoadedCollectibles: boolean;
  /** The collectibles request failed, so an empty `collections` is unknown. */
  hasCollectiblesError: boolean;
  positions: AccountPositions | null;
  /**
   * False until there are positions to show: a cached copy, which the load's
   * first data carries, or else the load's own read settling. `positions` is
   * empty both before then and when the account genuinely holds none, so
   * anything that has to tell those apart -- the Positions tab decides between
   * a spinner and its empty state from it -- needs this rather than the list
   * length.
   */
  hasLoadedPositions: boolean;
  /**
   * A positions read failed with no copy on screen to keep showing. Distinct
   * from an empty result: the tab renders an error rather than claiming the
   * account holds nothing. A read that fails with a copy on screen leaves the
   * copy and this flag alone, and the next good read clears it.
   */
  hasPositionsError: boolean;
  /**
   * The tokens Earn takes, with their rates, read wherever Positions shows or
   * Earn takes deposits (`waitForEarnCatalogNeeded`). Home prices the empty
   * state's "you could earn up to" projection with them; the read also fills
   * the session cache Earn's token picker lists from. Null until read.
   *
   * Fetched here rather than by the empty-state component because MultiPaneSlider
   * unmounts inactive panes, so a component-owned fetch would re-request on
   * every tab switch.
   */
  earnOptions: BlendEarnAssetOption[] | null;
  /**
   * The full pool catalog, read with `earnOptions`. It backs a position's
   * Deposit and pool details, and says whether Earn's pool is frozen before
   * Home opens Earn.
   */
  pools: BlendCatalogPool[];
}

type AccountData = NeedsReRoute | ResolvedAccountData;

/** One account on one network: which read a positions result belongs to. */
const accountKey = (network: string, publicKey: string) =>
  `${network}:${publicKey}`;

/**
 * The data on screen, while it is still this account's. A write that lands
 * late (a refresh, or collectibles after the load) goes onto it rather than
 * onto the copy it started from, so it doesn't undo what landed meanwhile.
 */
const sameAccountData = (
  latest: AccountData | null,
  data: { publicKey: string; networkDetails: NetworkDetails },
) =>
  latest?.type === AppDataType.RESOLVED &&
  accountKey(latest.networkDetails.network, latest.publicKey) ===
    accountKey(data.networkDetails.network, data.publicKey)
    ? latest
    : null;

function useGetAccountData(options: {
  showHidden: boolean;
  includeIcons: boolean;
}) {
  const reduxDispatch = useDispatch<AppDispatch>();
  const [_isMainnet, setIsMainnet] = useState(false);
  const [state, dispatch] = useReducer(
    reducer<AccountData, unknown>,
    initialState,
  );
  const { fetchData: fetchAppData } = useGetAppData();
  const { fetchData: fetchBalances } = useGetBalances(options);
  const { fetchData: fetchTokenPrices } = useGetTokenPrices();
  const { fetchData: fetchCollectibles } = useGetCollectibles({
    useCache: true,
  });
  // Every positions read here hits the network: the load shows the cached copy
  // itself (`getCachedPositions`) while its fresh read runs.
  const { fetchData: fetchPositions } = useGetPositions({ useCache: false });
  const { fetchData: fetchHistory } = useGetHistory();
  // `useGetHistory` hands out a new `fetchData` on every render, so the
  // History re-read below reads it from here, and the effect that follows a
  // position change doesn't start over on every render.
  const fetchHistoryRef = useRef(fetchHistory);
  fetchHistoryRef.current = fetchHistory;
  const store = useStore<AppState>();
  const awaitedChange = useSelector(awaitedPositionChangeSelector);
  // Writes that outlive the render they started in (the position change
  // follow-up, the refreshes, collectibles landing late) read the data they
  // merge into from here. `dispatchData` also sets it, so two writes landing
  // before the next render don't undo each other.
  const latestDataRef = useRef(state.data);
  latestDataRef.current = state.data;

  // Several readers write positions here, and they overlap: Home's load, the
  // 30s poll, the position change follow-up below, and the re-read when a
  // token's position screen opens (`refreshPositionData`). Each writes a
  // whole copy of the data, so a slow writer could put back older positions
  // than a faster one already showed; the load's Blockaid-scanned balances
  // take seconds, and their write would carry the positions the load read
  // before the deposit was indexed. So every positions read is numbered when
  // it starts, and every write carries the positions of the read that started
  // last.
  const positionsReadCountRef = useRef(0);
  const newestPositionsRef = useRef<{
    account: string;
    readNumber: number;
    positions: AccountPositions;
  } | null>(null);

  const readPositions = useCallback(
    async (params: FetchPositionsParams) => {
      positionsReadCountRef.current += 1;
      const readNumber = positionsReadCountRef.current;
      const positions = await fetchPositions(params);
      const account = accountKey(
        params.networkDetails.network,
        params.publicKey,
      );
      const newest = newestPositionsRef.current;
      if (
        !newest ||
        newest.account !== account ||
        readNumber > newest.readNumber
      ) {
        newestPositionsRef.current = { account, readNumber, positions };
      }
      return positions;
    },
    [fetchPositions],
  );

  const dispatchData = useCallback((payload: AccountData) => {
    const newest = newestPositionsRef.current;
    const isSameAccount =
      payload.type === AppDataType.RESOLVED &&
      newest?.account ===
        accountKey(payload.networkDetails.network, payload.publicKey);
    const data =
      isSameAccount && payload.hasLoadedPositions && newest
        ? { ...payload, positions: newest.positions }
        : payload;
    latestDataRef.current = data;
    dispatch({ type: "FETCH_DATA_SUCCESS", payload: data });
  }, []);

  const fetchData = async ({
    useAppDataCache = true,
    updatedAppData,
    shouldForceBalancesRefresh,
  }: {
    useAppDataCache: boolean;
    updatedAppData?: {
      publicKey?: string;
      network?: NetworkDetails;
    };
    shouldForceBalancesRefresh?: boolean;
  }) => {
    dispatch({ type: "FETCH_DATA_START" });
    try {
      if (updatedAppData && updatedAppData.publicKey) {
        await reduxDispatch(makeAccountActive(updatedAppData.publicKey));
      }

      if (updatedAppData && updatedAppData.network) {
        await reduxDispatch(changeNetwork(updatedAppData.network));
      }

      const appData = await fetchAppData(useAppDataCache, false);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        dispatchData(appData);
        return appData;
      }

      const publicKey = appData.account.publicKey;
      const networkDetails = appData.settings.networkDetails;
      const allowList = appData.settings.allowList;
      const isMainnetNetwork = isMainnet(networkDetails);

      // Started here rather than after the first dispatch, and never awaited (it
      // lands on its own below): until it resolves the Collectibles tab cannot
      // say where its Add action belongs, so running it alongside the balances
      // fetch keeps that gap short. It needs only the key and network, both
      // already known.
      const collectiblesRequest: Promise<FetchCollectiblesResult> =
        isCustomNetwork(networkDetails)
          ? Promise.resolve({ collections: [] })
          : fetchCollectibles({ publicKey, networkDetails });

      // Read fresh on every open, as History is. A copy cached in the last 3
      // minutes lands first, with the first balances, so the Positions tab
      // shows it with no spinner, and the fresh read replaces it. An account
      // switch (`shouldForceBalancesRefresh`) shows no cached copy, as its
      // balances don't either. The read is also started before the balances
      // await, and not awaited yet, so with nothing cached the tab's spinner
      // is as short as it can be.
      const cachedPositions = shouldForceBalancesRefresh
        ? null
        : getCachedPositions(store.getState(), { publicKey, networkDetails });
      const positionsRequest = readPositions({
        publicKey,
        networkDetails,
        useCache: false,
      });
      // Marks the promise handled without changing what `await positionsRequest`
      // throws below: it is first awaited several `await`s later (inside its own
      // try/catch), and a rejection landing in that gap would otherwise fire
      // Sentry's `unhandledrejection` handler on top of the deliberate
      // `captureException` call there.
      positionsRequest.catch(() => {});

      // Earn's catalog, the pools and the tokens they take: same treatment as
      // positions, started before the balances await so its round trips
      // overlap balances/collectibles/positions instead of adding to the
      // critical path in front of the Blockaid rescan below. Read wherever
      // Positions shows or Earn takes deposits, once the flags settle, without
      // holding up the requests started above, and landed as each arrives,
      // after the first balances dispatch. The pools say whether Earn's pool
      // is frozen, which Home's Earn tile checks before opening Earn; the
      // tokens price the empty state's "Earn up to". Both go to the session
      // cache too, which Earn's token picker lists from, so it opens with no
      // spinner. The copy cached there lands with the first balances, as
      // positions' does.
      const isCatalogNeededRequest = waitForEarnCatalogNeeded(
        store,
        networkDetails,
      );
      const poolsRequest = isCatalogNeededRequest.then((isNeeded) =>
        isNeeded ? readEarnPools({ store, networkDetails }) : null,
      );
      poolsRequest.catch(() => {});
      const earnOptionsRequest = isCatalogNeededRequest.then((isNeeded) =>
        isNeeded ? readEarnOptions({ store, networkDetails }) : null,
      );
      earnOptionsRequest.catch(() => {});

      // let's fetch *just* the balances (without Blockaid scan results) to quickly be able to show the user their balances
      const balancesResult = await fetchBalances(
        publicKey,
        isMainnetNetwork,
        networkDetails,
        !shouldForceBalancesRefresh,
        true, // skip the Blockaid scan,
      );

      if (isError<AccountBalances>(balancesResult)) {
        throw new Error(balancesResult.message);
      }

      const payload = {
        type: AppDataType.RESOLVED,
        allowList,
        publicKey,
        applicationState: appData.account.applicationState,
        balances: balancesResult,
        networkDetails,
        isScanAppended: false,
        collectibles: { collections: [] },
        hasLoadedCollectibles: false,
        hasCollectiblesError: false,
        positions: cachedPositions,
        hasLoadedPositions: Boolean(cachedPositions),
        hasPositionsError: false,
        earnOptions: getCachedEarnOptions(store.getState(), networkDetails),
        pools: getCachedEarnPools(store.getState(), networkDetails) ?? [],
      } as ResolvedAccountData;

      if (isMainnetNetwork) {
        try {
          const fetchedTokenPrices = await fetchTokenPrices({
            publicKey,
            balances: balancesResult.balances,
            networkDetails,
            useCache: true,
          });
          payload.tokenPrices = fetchedTokenPrices.tokenPrices;
          setIsMainnet(isMainnetNetwork);
        } catch (e) {
          payload.tokenPrices = null;
        }
      }

      dispatchData(payload);

      // The pool catalog lands as soon as it arrives rather than after the slower
      // reads below: until it does, Home can't tell whether Earn's pool is
      // frozen, and its entries into Earn open Earn regardless. It goes onto
      // `payload` too, so the load's later writes keep it.
      poolsRequest.then(
        (pools) => {
          if (pools) {
            payload.pools = pools;
            dispatchData({ ...payload });
          }
        },
        (error) => {
          captureException(`Error fetching pools on Account - ${error}`);
        },
      );
      // Not after the Blockaid rescan below either, which takes seconds for an
      // account holding tokens.
      earnOptionsRequest.then(
        (earnOptions) => {
          if (earnOptions) {
            payload.earnOptions = earnOptions;
            dispatchData({ ...payload });
          }
        },
        (error) => {
          // The empty state drops its "Earn up to" row, and Earn's token
          // picker reads them itself.
          captureException(`Error fetching earn options on Account - ${error}`);
        },
      );

      // Collectibles land as soon as they arrive too, and nothing below waits
      // for them: their request has no time limit, so one that never answers
      // would otherwise keep the Positions tab loading and hold up the
      // Blockaid rescan.
      collectiblesRequest.then(
        ({ error: collectiblesError, ...collectibles }) => {
          payload.collectibles = collectibles;
          payload.hasLoadedCollectibles = true;
          payload.hasCollectiblesError = !!collectiblesError;
          // Dispatched, not just assigned: the reducer holds this very object,
          // so mutating it changes what a later render reads but schedules no
          // render of its own. Without this the Collectibles tab kept waiting
          // on a result that had already arrived until some unrelated dispatch
          // happened to land. Onto the data on screen, not the load's copy:
          // this can be the load's last write, after a refresh.
          const latest = sameAccountData(latestDataRef.current, payload);
          if (latest) {
            dispatchData({
              ...latest,
              collectibles,
              hasLoadedCollectibles: true,
              hasCollectiblesError: !!collectiblesError,
            });
          }
        },
      );

      try {
        payload.positions = await positionsRequest;
      } catch (error) {
        // Non-fatal for the rest of Home: balances are already on screen, and
        // collectibles land on their own. Only the Positions tab changes what
        // it renders: a cached copy on screen stays, as on a failed 30s
        // refresh, and with none the tab says it couldn't load.
        payload.hasPositionsError = !cachedPositions;
        captureException(`Error fetching positions on Account - ${error}`);
      }
      payload.hasLoadedPositions = true;
      // Dispatched rather than only assigned, for the reason spelled out on the
      // collectibles dispatch above: the reducer holds this very object.
      dispatchData({ ...payload });

      if (isMainnetNetwork) {
        // now that the UI has renderered, on Mainnet, let's make an additional call to fetch the balances with the Blockaid scan results included
        try {
          const balancesResult = await fetchBalances(
            publicKey,
            isMainnetNetwork,
            networkDetails,
            false,
            false, // don't skip the Blockaid scan,
          );

          // Set on `payload` itself, as the sections above do. The reducer
          // fully replaces state per dispatch (helpers/request.ts:
          // `data: action.payload`), and later writes spread `payload` (the
          // earn options or the pool catalog, landing after the scan), so a
          // separate copy here would have them revert these two fields right
          // after the scan lands.
          payload.balances = balancesResult as AccountBalances;
          payload.isScanAppended = true;
          dispatchData({ ...payload });
        } catch (e) {
          captureException(`Error fetching scanned balances on Account - ${e}`);
        }
      }

      const backendSettings = await loadBackendSettings();
      reduxDispatch(saveBackendSettingsAction(backendSettings));
      return payload;
    } catch (error) {
      dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      captureException(`Error loading account data on Account - ${error}`);
      return error;
    }
  };

  const refreshAppData = async () => {
    try {
      const appData = await fetchAppData(false);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        return appData;
      }

      const publicKey = appData.account.publicKey;
      const networkDetails = appData.settings.networkDetails;
      const allowList = appData.settings.allowList;
      const applicationState = appData.account.applicationState;

      const payload = {
        ...state.data,
        allowList,
        publicKey,
        networkDetails,
        applicationState,
      } as ResolvedAccountData;
      dispatchData(payload);
      return payload;
    } catch (error) {
      captureException(`Error loading refresh app data on Account - ${error}`);
      return error;
    }
  };

  /**
   * Re-fetch balances *without* blanking the screen.
   *
   * `fetchData` opens with FETCH_DATA_START, which the shared reducer resolves
   * to `{ state: LOADING, data: null }`, and Account early-returns a
   * full-screen <Loading /> on LOADING. That is right for a cold load and wrong
   * for a refresh set off by dismissing a sheet: Home was replaced by a spinner
   * and the sheet lost its exit animation. Merge into the resolved data and
   * dispatch only on success, as the 30s polling effects below do.
   */
  const refreshBalances = async () => {
    if (!state.data || state.data.type === AppDataType.REROUTE) {
      return;
    }
    const resolvedData = state.data;

    try {
      const balancesResult = await fetchBalances(
        resolvedData.publicKey,
        // Derived per call from the network in hand. A flag cached across
        // fetches goes stale the moment the user switches away from mainnet,
        // and `fetchBalances` sends a mainnet `true` straight into the
        // Blockaid bulk scan.
        isMainnet(resolvedData.networkDetails),
        resolvedData.networkDetails,
        false,
      );

      if (isError<AccountBalances>(balancesResult)) {
        throw new Error(balancesResult.message);
      }

      // Onto the data on screen, not the copy taken before the read: that
      // copy would undo whatever landed meanwhile, such as collectibles.
      const latest = sameAccountData(latestDataRef.current, resolvedData);
      if (latest) {
        dispatchData({
          ...latest,
          balances: balancesResult,
          isScanAppended: true,
        } as ResolvedAccountData);
      }
    } catch (error) {
      // Deliberately not FETCH_DATA_ERROR: a background refresh that fails has
      // to leave the good data on screen rather than swap it for the error
      // view.
      captureException(`Error refreshing balances on Account - ${error}`);
    }
  };

  /**
   * Re-read the account's History into its cache, which a token's Activity is
   * built from. A read that fails is reported and leaves the cached History
   * as it is.
   */
  const refreshHistory = useCallback(
    (publicKey: string, networkDetails: NetworkDetails) =>
      // Asked to throw: otherwise a failed read comes back as an empty
      // History, which would replace the cached one.
      fetchHistoryRef
        .current(publicKey, networkDetails, false, { throwOnFailure: true })
        .catch((error) => {
          captureException(
            `Error refreshing a token's activity on Account - ${error}`,
          );
        }),
    [],
  );

  /**
   * Re-read positions and the account's History as a token's position screen
   * opens, so its figures and Activity (built from the History cache) are
   * current. The two reads run side by side and land on their own: positions
   * onto the data on screen, through the numbered reads above, so an older
   * read landing later can't put back older figures; History into its cache.
   * The screen keeps what it shows until then, and a read that fails changes
   * nothing.
   */
  const refreshPositionData = async () => {
    const data = latestDataRef.current;
    if (!data || data.type !== AppDataType.RESOLVED) {
      return;
    }
    const { publicKey, networkDetails } = data;

    await Promise.all([
      readPositions({ publicKey, networkDetails, useCache: false }).then(
        (positions) => {
          const latest = sameAccountData(latestDataRef.current, data);
          if (latest) {
            dispatchData({ ...latest, positions, hasPositionsError: false });
          }
        },
        (error) => {
          captureException(
            `Error refreshing a token's position on Account - ${error}`,
          );
        },
      ),
      refreshHistory(publicKey, networkDetails),
    ]);
  };

  // Once Home has this account's positions on screen, follow a deposit or a
  // withdrawal until Positions show it. Positions trail the ledger by a few
  // seconds (see AwaitedPositionChange), so the copy shown at load, cached or
  // freshly read, can still be missing it. Re-read every few seconds, putting
  // each read on screen, until the change shows or the wait expires; the 30s
  // poll carries on from there. A read that fails, or can't tell, keeps the
  // wait going. Always reads at least once, even after the wait expired: the
  // load's own read may have run before the change was indexed. Once the
  // change shows, History is read again, once, so Activity lists it too.
  const loadedAccount =
    state.data?.type === AppDataType.RESOLVED && state.data.hasLoadedPositions
      ? accountKey(state.data.networkDetails.network, state.data.publicKey)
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
      const data = latestDataRef.current;
      if (!data || data.type !== AppDataType.RESOLVED) {
        return;
      }
      try {
        const positions = await readPositions({
          publicKey: data.publicKey,
          networkDetails: data.networkDetails,
          useCache: false,
        });
        const latest = latestDataRef.current;
        if (
          isCancelled ||
          latest?.type !== AppDataType.RESOLVED ||
          latest.publicKey !== awaitedChange.publicKey ||
          latest.networkDetails.network !== awaitedChange.network
        ) {
          return;
        }
        dispatchData({ ...latest, positions, hasPositionsError: false });
        if (
          hasPositionChangeLanded(
            positions,
            awaitedChange,
            latest.networkDetails,
          )
        ) {
          reduxDispatch(saveAwaitedPositionChange(null));
          refreshHistory(latest.publicKey, latest.networkDetails);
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
    dispatchData,
    reduxDispatch,
    refreshHistory,
  ]);

  useEffect(() => {
    if (!state.data || state.data.type === AppDataType.REROUTE || !_isMainnet) {
      return;
    }
    const resolvedData = state.data;

    const interval = setInterval(async () => {
      try {
        const fetchedTokenPrices = await fetchTokenPrices({
          publicKey: resolvedData.publicKey,
          balances: resolvedData.balances.balances,
          networkDetails: resolvedData.networkDetails,
          useCache: false,
        });
        // Onto the data on screen, as in `refreshBalances`.
        const latest = sameAccountData(latestDataRef.current, resolvedData);
        if (latest) {
          dispatchData({
            ...latest,
            tokenPrices: fetchedTokenPrices.tokenPrices,
          });
        }
      } catch (error) {
        captureException(`Error refreshing token prices on Account - ${error}`);
      }
    }, 30000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [_isMainnet, state.data]);

  useEffect(() => {
    // refresh balances every 30 seconds

    if (!state.data || state.data.type === AppDataType.REROUTE) {
      return;
    }
    const resolvedData = state.data;

    const interval = setInterval(async () => {
      try {
        const publicKey = resolvedData.publicKey;
        const networkDetails = resolvedData.networkDetails;
        // Earn's catalog too, so the rates Earn's token picker opens with
        // follow Home's ticks and a pool frozen meanwhile shows. It lands in
        // a write of its own, onto the data on screen, so a slow Earn backend
        // doesn't hold up the balances. A list whose read fails keeps the
        // copy on screen.
        const keepOnFailure = <T,>(request: Promise<T>, list: string) =>
          request.catch((error) => {
            captureException(`Error refreshing ${list} on Account - ${error}`);
            return null;
          });
        waitForEarnCatalogNeeded(store, networkDetails)
          .then((isNeeded) =>
            isNeeded
              ? Promise.all([
                  keepOnFailure(
                    readEarnPools({ store, networkDetails }),
                    "pools",
                  ),
                  keepOnFailure(
                    readEarnOptions({ store, networkDetails }),
                    "earn options",
                  ),
                ])
              : null,
          )
          .then((catalog) => {
            const [refreshedPools, refreshedEarnOptions] = catalog ?? [];
            const latest = sameAccountData(latestDataRef.current, resolvedData);
            if (!latest || (!refreshedPools && !refreshedEarnOptions)) {
              return;
            }
            dispatchData({
              ...latest,
              pools: refreshedPools ?? latest.pools,
              earnOptions: refreshedEarnOptions ?? latest.earnOptions,
            } as AccountData);
          })
          .catch((error) => {
            captureException(
              `Error refreshing Earn's catalog on Account - ${error}`,
            );
          });
        const balancesResult = await fetchBalances(
          publicKey,
          _isMainnet,
          networkDetails,
          false,
        );

        let refreshedPositions = resolvedData.positions;
        let refreshedPositionsError = false;
        try {
          // A fresh read every tick: the whole point of the interval.
          refreshedPositions = await readPositions({
            publicKey,
            networkDetails,
            useCache: false,
          });
        } catch (error) {
          refreshedPositionsError = true;
          captureException(`Error refreshing positions on Account - ${error}`);
        }

        // Onto the data on screen, as in `refreshBalances`.
        const latest = sameAccountData(latestDataRef.current, resolvedData);
        if (!latest) {
          return;
        }
        const payload = {
          ...latest,
          balances: balancesResult,
          isScanAppended: true,
          positions: refreshedPositions,
          // Only surfaced when there is no prior data left to keep showing --
          // otherwise a single flaky tick would flip the Positions tab from
          // rows to an error banner and back every 30s even though the last
          // good read is still sitting right here in `refreshedPositions`.
          // The load's failed read does the same when it has a cached copy
          // on screen (`fetchData` above).
          hasPositionsError: refreshedPositionsError && !resolvedData.positions,
        } as AccountData;
        dispatchData(payload);
      } catch (error) {
        captureException(`Error refreshing balances on Account - ${error}`);
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [
    _isMainnet,
    state.data,
    fetchBalances,
    readPositions,
    dispatchData,
    store,
  ]);

  return {
    state,
    fetchData,
    refreshAppData,
    refreshBalances,
    refreshPositionData,
  };
}

export { useGetAccountData, RequestState };
