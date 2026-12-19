import { useReducer } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";

import {
  getAccountBalances,
  getAssetIcons,
  getHiddenAssets,
  getAssetIconCache,
} from "@shared/api/internal";
import { NetworkDetails } from "@shared/constants/stellar";
import { AssetIcons } from "@shared/api/types";
import {
  AccountBalancesInterface,
  BalanceMap,
  Balances,
} from "@shared/api/types/backend-api";
import { RequestState } from "constants/request";
import { initialState, isCacheValid, reducer } from "helpers/request";
import { filterHiddenBalances, sortBalances } from "popup/helpers/account";
import { AssetType } from "@shared/api/types/account-balance";
import { settingsSelector } from "popup/ducks/settings";
import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { AppDispatch, AppState } from "popup/App";
import {
  balancesV2Selector,
  waitForRemoteConfig,
} from "popup/ducks/remoteConfig";
import {
  balancesSelector,
  iconsSelector,
  saveBalancesForAccount,
  saveIconsForBalances,
  saveTokenLists,
  tokensListsSelector,
} from "popup/ducks/cache";

const formatBalances = async ({
  publicKey,
  network,
  balances,
  showHidden,
}: {
  publicKey: string;
  network: string;
  balances: NonNullable<BalanceMap>;
  showHidden: boolean;
}) => {
  const unfilteredBalances = sortBalances(balances);
  if (!showHidden) {
    const hiddenAssets = await getHiddenAssets({
      activePublicKey: publicKey,
      network,
    });
    return {
      balances: sortBalances(
        filterHiddenBalances(balances, hiddenAssets.hiddenAssets),
      ),
      unfilteredBalances,
    };
  }
  return { balances: unfilteredBalances, unfilteredBalances };
};

/**
 * `balances` with each token's Blockaid verdict taken from `previous`, the
 * cached map for the same account (matched by the map's own keys). For a read
 * that skipped the scan, whose tokens all come back with the default verdict:
 * it is saved to the cache that Send, Swap and Earn open from, so without this
 * every such read would drop the warnings the last scan found. A token
 * `previous` doesn't hold keeps that default, which reads as benign until a
 * scanned read replaces it; Home's balances section rescans at once when an
 * unscanned read brings one.
 */
export const keepBlockaidVerdicts = (
  balances: Balances,
  previous: Balances | undefined,
): Balances => {
  if (!balances || !previous) {
    return balances;
  }
  return Object.fromEntries(
    Object.entries(balances).map(([key, balance]) => {
      const verdict = previous[key]?.blockaidData;
      return [key, verdict ? { ...balance, blockaidData: verdict } : balance];
    }),
  ) as BalanceMap;
};

/**
 * Reads are numbered as they start, across every caller, and the cache keeps
 * the balances of the newest read to land per account: a slow read (a Home
 * poll round that started before a send) can't put older balances back over
 * a newer read's in the cache Send, Swap and Earn open from. A scanned read
 * that newer unscanned reads overtook still brings its verdicts, unless a
 * newer scan has landed since.
 */
let balancesReadCount = 0;
const newestCachedRead = new Map<string, number>();
const newestCachedScan = new Map<string, number>();

export interface AccountBalances {
  balances: AssetType[];
  // `balances` with no visibility filtering. Hidden assets are a display
  // preference; anything that feeds transaction construction (e.g. "does a
  // trustline already exist?") must consult this list, or a hidden held asset
  // reads as unheld.
  unfilteredBalances?: AssetType[];
  isFunded: AccountBalancesInterface["isFunded"];
  subentryCount: AccountBalancesInterface["subentryCount"];
  error?: AccountBalancesInterface["error"];
  localOnlyTokenIds?: AccountBalancesInterface["localOnlyTokenIds"];
  icons?: AssetIcons;
}

function useGetBalances(options: {
  showHidden: boolean;
  includeIcons: boolean;
  // Canonicals to resolve icons for alongside the held balances (e.g. the
  // swap flow's default destination, which the account may not hold).
  additionalIconAssetIds?: string[];
}) {
  const reduxDispatch = useDispatch<AppDispatch>();
  const store = useStore<AppState>();
  const [state, dispatch] = useReducer(
    reducer<AccountBalances, unknown>,
    initialState,
  );
  const { assetsLists } = useSelector(settingsSelector);
  const cachedBalances = useSelector(balancesSelector);
  const cachedIcons = useSelector(iconsSelector);
  const cachedTokenLists = useSelector(tokensListsSelector);

  const fetchData = async (
    publicKey: string,
    isMainnet: boolean,
    networkDetails: NetworkDetails,
    useCache = false,
    shouldSkipScan = false,
  ): Promise<AccountBalances | Error> => {
    dispatch({ type: "FETCH_DATA_START" });
    balancesReadCount += 1;
    const readNumber = balancesReadCount;
    try {
      const cachedBalanceData =
        cachedBalances[networkDetails.network]?.[publicKey];
      const isBalancesCacheValid = isCacheValid(cachedBalanceData);

      const readBalances =
        useCache && isBalancesCacheValid
          ? cachedBalanceData
          : await waitForRemoteConfig(store).then(() =>
              getAccountBalances(
                publicKey,
                networkDetails,
                isMainnet,
                shouldSkipScan,
                // Read the flag from the store at call time (not a
                // render-captured value) so a freshly resolved Amplitude flag
                // isn't missed — mirrors useGetTokenPrices.
                balancesV2Selector(store.getState()),
              ),
            );
      // From the store at call time, not this render's copy: a scanned read
      // that landed since then holds the newest verdicts.
      const accountBalances = shouldSkipScan
        ? {
            ...readBalances,
            balances: keepBlockaidVerdicts(
              readBalances.balances,
              balancesSelector(store.getState())[networkDetails.network]?.[
                publicKey
              ]?.balances,
            ),
          }
        : readBalances;

      const { balances, unfilteredBalances } = await formatBalances({
        publicKey,
        network: networkDetails.network,
        balances: accountBalances.balances as NonNullable<BalanceMap>,
        showHidden: options.showHidden,
      });
      const payload = {
        isFunded: accountBalances.isFunded,
        subentryCount: accountBalances.subentryCount,
        error: accountBalances.error,
        localOnlyTokenIds: accountBalances.localOnlyTokenIds,
        balances,
        unfilteredBalances,
      } as AccountBalances;

      if (options.includeIcons) {
        let cachedIconsFromCache = cachedIcons;
        if (!Object.keys(cachedIcons).length) {
          const backgroundCachedIcons = await getAssetIconCache({
            activePublicKey: publicKey,
          });

          cachedIconsFromCache = { ...backgroundCachedIcons.icons };
        }
        const assetsListsData =
          useCache && cachedTokenLists.length
            ? cachedTokenLists
            : await getCombinedAssetListData({
                networkDetails,
                assetsLists,
              });

        const icons = await getAssetIcons({
          balances: accountBalances.balances,
          networkDetails,
          assetsListsData,
          cachedIcons: cachedIconsFromCache,
          additionalAssetIds: options.additionalIconAssetIds,
        });
        payload.icons = icons;
        reduxDispatch(saveTokenLists(assetsListsData));
        reduxDispatch(saveIconsForBalances({ icons }));
      }

      let cacheBalances = accountBalances;
      if (shouldSkipScan && accountBalances.balances) {
        // A scanned read that landed while this one was formatted holds
        // newer verdicts than the ones copied above: the cache and the
        // caller take those.
        const latest = keepBlockaidVerdicts(
          accountBalances.balances,
          balancesSelector(store.getState())[networkDetails.network]?.[
            publicKey
          ]?.balances,
        ) as BalanceMap;
        // The formatted lists hold the map's own balance objects.
        const refreshed = new Map(
          Object.entries(accountBalances.balances).map(([key, balance]) => [
            balance as AssetType,
            latest[key] as AssetType,
          ]),
        );
        const refresh = (list: AssetType[]) =>
          list.map((balance) => refreshed.get(balance) ?? balance);
        payload.balances = refresh(payload.balances);
        payload.unfilteredBalances =
          payload.unfilteredBalances && refresh(payload.unfilteredBalances);
        cacheBalances = { ...accountBalances, balances: latest };
      }

      const cacheKey = `${networkDetails.network}:${publicKey}`;
      const isFreshRead = !(useCache && !!cachedBalanceData);
      if (isFreshRead && readNumber > (newestCachedRead.get(cacheKey) ?? 0)) {
        // we have fetched new balance data from the API, update the cache
        newestCachedRead.set(cacheKey, readNumber);
        if (!shouldSkipScan) {
          newestCachedScan.set(cacheKey, readNumber);
        }
        reduxDispatch(
          saveBalancesForAccount({
            publicKey,
            balances: cacheBalances,
            networkDetails,
          }),
        );
      } else if (
        isFreshRead &&
        !shouldSkipScan &&
        readNumber > (newestCachedScan.get(cacheKey) ?? 0)
      ) {
        // Newer unscanned reads landed first: the scan's verdicts go onto
        // their balances, which stay.
        const newer = balancesSelector(store.getState())[
          networkDetails.network
        ]?.[publicKey];
        if (newer) {
          newestCachedScan.set(cacheKey, readNumber);
          reduxDispatch(
            saveBalancesForAccount({
              publicKey,
              balances: {
                ...newer,
                balances: keepBlockaidVerdicts(
                  newer.balances,
                  accountBalances.balances,
                ),
              },
              networkDetails,
            }),
          );
        }
      }

      dispatch({ type: "FETCH_DATA_SUCCESS", payload });
      return payload;
    } catch (error) {
      dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      throw new Error(`Failed to fetch balances - ${error}`);
    }
  };

  return {
    state,
    fetchData,
  };
}

export { useGetBalances, RequestState };
